import { correctBeautyTypos, foldProductText } from '../../../worker/src/feedQuality';
import Fuse from 'fuse.js';
import type { Product } from '../types';
import { extractGtinFromProduct, isDirectProductUrl, normalizeGtinForMatch, parseGtinInput, parseQuantityUnit } from './validation';

export type MatchVerdict =
  | 'exact_barcode'
  | 'verified_match'
  | 'possible_match'
  | 'brand_mismatch'
  | 'size_mismatch'
  | 'variant_mismatch'
  | 'no_match';

export interface ProductMatchCandidate {
  barcode?: string;
  brand?: string;
  productId?: string;
  name?: string;
  quantity?: string;
  variant?: string;
  url?: string | null;
  isLiveGrounded?: boolean;
}

export interface ProductMatchResult {
  verdict: MatchVerdict;
  compatible: boolean;
  score: number;
  matchedBy: 'barcode' | 'identifier' | 'brand_name_size' | 'none';
  reasons: string[];
}

export function normalizeText(value: string): string {
  return foldProductText(value)
    .replace(/[^a-z0-9\s%+.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeSignificant(value: string): string[] {
  const stopWords = new Set(['for', 'with', 'and', 'the', 'all', 'skin', 'face', 'in', 'ml', 'g', 'gm', 'pa']);
  return normalizeText(value)
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w) && !/^\d+(?:ml|g|gm)?$/.test(w));
}

function getBrandTokens(brand: string): string[] {
  return normalizeText(brand)
    .split(/\s+/)
    .filter((t) => t.length >= 2 && t !== 'new' && t !== 'york' && t !== 'cosmetics');
}

function brandsAreCompatible(expectedBrand: string, candidateText: string): boolean {
  const expectedNorm = normalizeText(expectedBrand);
  const candNorm = normalizeText(candidateText);
  if (!expectedNorm || !candNorm) return true;
  if (candNorm.includes(expectedNorm) || expectedNorm.includes(candNorm)) return true;
  const tokens = getBrandTokens(expectedBrand);
  return tokens.length > 0 && tokens.every((t) => candNorm.includes(t));
}

/**
 * Inspect a retailer URL slug or title against the catalog brand to catch scraper cross-brand mixups
 * (e.g., a Hyphen product URL attached to a Dot & Key product).
 */
export function urlMatchesProductBrand(url: string | null | undefined, brand: string, productName?: string): boolean {
  if (!url) return true;
  try {
    const parsed = new URL(url);
    // Search URLs and opaque ASIN/ID paths (/dp/B0..., /gp/product/..., /p/12345) carry no slug text to inspect
    if (
      parsed.pathname.includes('/search') ||
      parsed.pathname === '/s' ||
      /^\/marketplace\/product\/[^/]+\/?$/i.test(parsed.pathname) ||
      /^\/(?:dp|gp\/product)\/[A-Z0-9]{10}\b/i.test(parsed.pathname) ||
      /^\/p\/\d+/.test(parsed.pathname)
    ) {
      return true;
    }
    const slugText = decodeURIComponent(parsed.pathname).replace(/[-_/]+/g, ' ').toLowerCase();
    const brandTokens = getBrandTokens(brand);
    if (brandTokens.length === 0) return true;

    const brandHit = brandTokens.some((token) => slugText.includes(token));
    if (brandHit) return true;

    // Also allow if the full distinctive product name words appear in the slug (brand omitted in URL)
    if (productName) {
      const nameTokens = tokenizeSignificant(productName).slice(0, 3);
      const hits = nameTokens.filter((t) => slugText.includes(t)).length;
      if (hits >= Math.min(2, nameTokens.length)) return true;
    }

    return false;
  } catch {
    return true;
  }
}

export function checkSizesCompatible(
  sizeA: string | undefined,
  sizeB: string | undefined
): { compatible: boolean; reason?: string } {
  if (!sizeA || !sizeB) {
    return { compatible: true };
  }
  const parsedA = parseQuantityUnit(sizeA);
  const parsedB = parseQuantityUnit(sizeB);
  if (!parsedA || !parsedB) {
    return { compatible: true };
  }
  if (parsedA.unit !== parsedB.unit) {
    return {
      compatible: false,
      reason: `Unit mismatch (${parsedA.raw} vs ${parsedB.raw})`,
    };
  }
  const maxAmt = Math.max(parsedA.amount, parsedB.amount);
  const diffRatio = Math.abs(parsedA.amount - parsedB.amount) / maxAmt;
  if (diffRatio > 0.00001) {
    return {
      compatible: false,
      reason: `Size mismatch (${parsedA.raw} vs ${parsedB.raw})`,
    };
  }
  return { compatible: true };
}

/**
 * Deterministic 6-step Product Matching Engine:
 * 1. Barcode/GTIN -> 2. Brand -> 3. Product ID -> 4. Name -> 5. Size -> 6. Variant.
 */
export function evaluateProductMatch(
  product: Product,
  candidate: ProductMatchCandidate
): ProductMatchResult {
  const reasons: string[] = [];
  // Shade-sensitive products need structured shade evidence, not a similar title.
  if (product.category === 'makeup') {
    return { verdict: 'possible_match', compatible: true, score: 0.5, matchedBy: 'none', reasons: ['Exact shade evidence is not available in this catalogue'] };
  }
  const productGtin = extractGtinFromProduct(product);

  // 1. Barcode / GTIN priority
  if (candidate.barcode && productGtin) {
    const cleanCand = candidate.barcode.trim();
    if (cleanCand === productGtin) {
      return {
        verdict: 'exact_barcode',
        compatible: true,
        score: 1,
        matchedBy: 'barcode',
        reasons: [`Exact GTIN/Barcode match (${productGtin})`],
      };
    }
    return {
      verdict: 'no_match',
      compatible: false,
      score: 0,
      matchedBy: 'barcode',
      reasons: [`Barcode mismatch (expected ${productGtin}, got ${cleanCand})`],
    };
  }

  // 2. Strict brand check (title/brand & URL slug)
  if (candidate.brand && !brandsAreCompatible(product.brand, candidate.brand)) {
    return {
      verdict: 'brand_mismatch',
      compatible: false,
      score: 0,
      matchedBy: 'none',
      reasons: [`Brand mismatch: expected "${product.brand}", got "${candidate.brand}"`],
    };
  }
  const isCanonicalOfficialUrl = (() => {
    if (!candidate.url || !product.officialUrl) return false;
    try {
      const official = new URL(product.officialUrl);
      const listed = new URL(candidate.url);
      return official.hostname === listed.hostname
        && official.pathname.replace(/\/+$/, '') === listed.pathname.replace(/\/+$/, '');
    } catch {
      return false;
    }
  })();
  if (candidate.url && !isCanonicalOfficialUrl && !urlMatchesProductBrand(candidate.url, product.brand, product.name)) {
    return {
      verdict: 'brand_mismatch',
      compatible: false,
      score: 0,
      matchedBy: 'none',
      reasons: [`Retailer URL path does not match ${product.brand} ${product.name}`],
    };
  }

  // 3. Identifier check
  const idMatch =
    Boolean(candidate.productId) &&
    (candidate.productId === product.id || candidate.productId === product.slug);
  if (idMatch) {
    const sizeCheck = checkSizesCompatible(product.quantity, candidate.quantity);
    if (!sizeCheck.compatible) {
      return {
        verdict: 'size_mismatch',
        compatible: false,
        score: 0.4,
        matchedBy: 'identifier',
        reasons: [sizeCheck.reason ?? 'Incompatible product size'],
      };
    }
    const hasNameEvidence = Boolean(candidate.name && tokenizeSignificant(candidate.name).length > 0);
    const hasDirectUrl = !candidate.url || isDirectProductUrl(candidate.url);
    if (!candidate.quantity || !hasNameEvidence || !hasDirectUrl) {
      return {
        verdict: 'possible_match',
        compatible: true,
        score: 0.62,
        matchedBy: 'identifier',
        reasons: ['Product identifier matches, but exact retailer variant evidence is incomplete'],
      };
    }
    return {
      verdict: 'verified_match',
      compatible: true,
      score: 0.96,
      matchedBy: 'identifier',
      reasons: ['Matched by canonical product identifier and compatible size'],
    };
  }

  // 4. Product Name similarity
  const expectedTokens = tokenizeSignificant(product.name);
  const candText = candidate.name || '';
  const candTokens = tokenizeSignificant(candText);
  if (candTokens.length === 0) {
    return {
      verdict: 'no_match',
      compatible: false,
      score: 0,
      matchedBy: 'none',
      reasons: ['Insufficient product name information to match'],
    };
  }

  const overlapCount = expectedTokens.filter((t) => candTokens.includes(t)).length;
  const overlapScore = expectedTokens.length > 0 ? overlapCount / expectedTokens.length : 0;

  if (overlapScore < 0.45) {
    return {
      verdict: 'no_match',
      compatible: false,
      score: overlapScore,
      matchedBy: 'none',
      reasons: [`Product name overlap too low (${Math.round(overlapScore * 100)}%)`],
    };
  }

  // 4b. Reject combo/duo packs when searching for a single pack, and reject obvious product-type mismatches
  const expLowerFull = `${product.name} ${product.subcategory || ''}`.toLowerCase();
  const candLowerFull = `${candText} ${candidate.variant || ''} ${candidate.url || ''}`.toLowerCase();
  const isComboExpected = /\b(combo|duo|trio|pack of \d|set of \d|twin pack)\b/.test(expLowerFull);
  const isComboCandidate = /\b(combo|duo|trio|pack of \d|set of \d|twin pack)\b/.test(candLowerFull);
  if (!isComboExpected && isComboCandidate) {
    return {
      verdict: 'variant_mismatch',
      compatible: false,
      score: overlapScore * 0.4,
      matchedBy: 'brand_name_size',
      reasons: ['Combo/multi-pack listing excluded for single-pack product'],
    };
  }

  const productTypes = ['sunscreen', 'cleanser', 'serum', 'moisturizer', 'moisturiser', 'toner', 'lipstick', 'mascara', 'foundation', 'shampoo'];
  const expType = productTypes.find((t) => expLowerFull.includes(t));
  const candType = productTypes.find((t) => candLowerFull.includes(t));
  if (expType && candType && expType !== candType && !(expType.startsWith('moistur') && candType.startsWith('moistur'))) {
    return {
      verdict: 'no_match',
      compatible: false,
      score: 0.1,
      matchedBy: 'none',
      reasons: [`Product type mismatch (${expType} vs ${candType})`],
    };
  }

  // 5. Product Size check: a missing retailer size can be possible, never verified.
  const sizeCheck = checkSizesCompatible(product.quantity, candidate.quantity);
  if (!sizeCheck.compatible) {
    return {
      verdict: 'size_mismatch',
      compatible: false,
      score: overlapScore * 0.5,
      matchedBy: 'brand_name_size',
      reasons: [sizeCheck.reason ?? 'Incompatible size'],
    };
  }

  // 6. Variant / formulation / hardware configuration check
  const pctExpected: string[] = product.name.match(/\b\d+%/g) ?? [];
  const pctCandidate: string[] = candText.match(/\b\d+%/g) ?? [];
  if (pctExpected.length > 0 && pctCandidate.length > 0) {
    const samePct = pctExpected.every((p) => pctCandidate.includes(p));
    if (!samePct) {
      return {
        verdict: 'variant_mismatch',
        compatible: false,
        score: overlapScore * 0.5,
        matchedBy: 'brand_name_size',
        reasons: [`Concentration mismatch (${pctExpected.join(',')} vs ${pctCandidate.join(',')})`],
      };
    }
  }

  // Electronics configuration check (storage/RAM/GPU/model tier)
  const isTechCategory = ['smartphones', 'laptops', 'pc-components', 'gaming', 'electronics'].includes(product.category);
  if (isTechCategory) {
    const expLower = `${product.name} ${product.quantity}`.toLowerCase();
    const candLower = `${candText} ${candidate.quantity ?? ''} ${candidate.variant ?? ''}`.toLowerCase();

    const extractSpecs = (txt: string) => ({
      storages: [...txt.matchAll(/\b(\d+\s*(?:gb|tb))\b/gi)].map((m) => m[1].replace(/\s+/g, '').toLowerCase()),
      gpus: [...txt.matchAll(/\b((?:rtx|gtx|rx)\s*\d{3,4}(?:\s*ti|\s*super)?)\b/gi)].map((m) => m[1].replace(/\s+/g, '').toLowerCase()),
      tiers: ['pro max', 'ultra', 'plus', 'mini', 'fe', 'ti', 'super'].filter((t) => new RegExp(`\\b${t}\\b`, 'i').test(txt)),
    });

    const expSpecs = extractSpecs(expLower);
    const candSpecs = extractSpecs(candLower);

    if (expSpecs.gpus.length > 0 && candSpecs.gpus.length > 0 && expSpecs.gpus[0] !== candSpecs.gpus[0]) {
      return {
        verdict: 'variant_mismatch',
        compatible: false,
        score: overlapScore * 0.45,
        matchedBy: 'brand_name_size',
        reasons: [`GPU configuration mismatch (${expSpecs.gpus[0].toUpperCase()} vs ${candSpecs.gpus[0].toUpperCase()})`],
      };
    }
    if (expSpecs.storages.length > 0 && candSpecs.storages.length > 0) {
      const sharesStorage = expSpecs.storages.some((s) => candSpecs.storages.includes(s));
      if (!sharesStorage) {
        return {
          verdict: 'variant_mismatch',
          compatible: false,
          score: overlapScore * 0.5,
          matchedBy: 'brand_name_size',
          reasons: [`Storage/memory mismatch (${expSpecs.storages.join('/')} vs ${candSpecs.storages.join('/')})`],
        };
      }
    }
    if (expSpecs.tiers.length !== candSpecs.tiers.length || !expSpecs.tiers.every((t) => candSpecs.tiers.includes(t))) {
      if (expSpecs.tiers.length > 0 || candSpecs.tiers.length > 0) {
        return {
          verdict: 'variant_mismatch',
          compatible: false,
          score: overlapScore * 0.5,
          matchedBy: 'brand_name_size',
          reasons: [`Model tier mismatch (${expSpecs.tiers.join(' ') || 'standard'} vs ${candSpecs.tiers.join(' ') || 'standard'})`],
        };
      }
    }
  }

  if (candidate.variant && product.name.includes(' - ')) {
    const expectedShade = product.name.split(' - ').pop()?.toLowerCase().trim();
    if (expectedShade && !candidate.variant.toLowerCase().includes(expectedShade)) {
      reasons.push(`Variant difference detected (${expectedShade} vs ${candidate.variant})`);
      return {
        verdict: 'variant_mismatch',
        compatible: false,
        score: overlapScore * 0.65,
        matchedBy: 'brand_name_size',
        reasons,
      };
    }
  }

  const productSizeKnown = Boolean(parseQuantityUnit(product.quantity));
  const candidateSizeKnown = Boolean(parseQuantityUnit(candidate.quantity));
  const directUrl = !candidate.url || isDirectProductUrl(candidate.url);
  const isStrong = overlapScore >= 0.7 && directUrl && (!productSizeKnown || candidateSizeKnown);
  return {
    verdict: isStrong ? 'verified_match' : 'possible_match',
    compatible: true,
    score: Math.min(isStrong ? 0.95 : 0.68, 0.5 + overlapScore * 0.45),
    matchedBy: 'brand_name_size',
    reasons: [
      isStrong
        ? 'Matched on brand, formulation tokens, and compatible size'
        : !directUrl
          ? 'Search-page link needs direct retailer variant confirmation'
          : productSizeKnown && !candidateSizeKnown
            ? 'Name matches, but retailer pack size is not confirmed'
            : 'Partial name match on compatible brand and size',
    ],
  };
}

export function findProductByBarcode(products: Product[], rawCode: string): Product | undefined {
  const cleaned = parseGtinInput(rawCode);
  const normalized = cleaned && normalizeGtinForMatch(cleaned);
  if (!normalized) return undefined;
  return products.find((p) => {
    const productGtin = extractGtinFromProduct(p);
    return productGtin !== undefined && normalizeGtinForMatch(productGtin) === normalized;
  });
}

function requiredLocalType(query: string): string | null {
  const text = normalizeText(correctBeautyTypos(query));
  if (/\b(sunscreen|spf)\b/.test(text)) return 'sunscreen';
  if (/\blipstick\b/.test(text)) return 'lipstick';
  if (/\bfoundation\b/.test(text)) return 'foundation';
  if (/\bmascara\b/.test(text)) return 'mascara';
  if (/\b(cleanser|face wash)\b/.test(text)) return 'cleanser';
  if (/\b(moisturiser|moisturizer)\b/.test(text)) return 'moisturiser';
  if (/\bserum\b/.test(text)) return 'serum';
  if (/\btoner\b/.test(text)) return 'toner';
  if (/\b(perfume|fragrance|edp|edt|cologne)\b/.test(text)) return 'perfume';
  if (/\b(shampoo|haircare|hair care|conditioner)\b/.test(text)) return 'haircare';
  if (/\b(bodycare|body care|body wash|body lotion)\b/.test(text)) return 'bodycare';
  if (/\b(lip care|lip balm|lip mask)\b/.test(text)) return 'lipcare';
  return null;
}

function productMatchesLocalType(product: Product, type: string): boolean {
  const text = normalizeText(`${product.name} ${product.subcategory}`);
  if (type === 'sunscreen') return /\b(sunscreen|spf)\b/.test(text);
  if (type === 'cleanser') return /\b(cleanser|face wash)\b/.test(text);
  if (type === 'moisturiser') return /\b(moisturiser|moisturizer|cream|lotion)\b/.test(text);
  if (type === 'perfume') return /\b(perfume|fragrance|edp|edt|eau de parfum|mist|cologne)\b/.test(text);
  if (type === 'haircare') return /\b(shampoo|haircare|hair|conditioner)\b/.test(text);
  if (type === 'bodycare') return /\b(bodycare|body|lotion|wash)\b/.test(text);
  if (type === 'lipcare') return /\b(lip care|lip balm|lip mask)\b/.test(text);
  return text.includes(type);
}

export function searchProductsLocal(products: Product[], query: string): Product[] {
  const trimmed = normalizeText(correctBeautyTypos(query))
    .replace(/\bsunblock\b|\bsun protection\b/g, 'sunscreen')
    .replace(/\bface wash\b/g, 'cleanser')
    .replace(/\bmoisturizer\b/g, 'moisturiser');
  if (!trimmed) return products;

  // Priority 1: Exact barcode lookup if numeric 8-14 digits
  if (/^\d{8,14}$/.test(trimmed)) {
    const exact = findProductByBarcode(products, trimmed);
    if (exact) return [exact];
  }

  const requiredType = requiredLocalType(trimmed);
  const wantedBrand = products.map(p => normalizeText(p.brand)).find(b => b && (' ' + trimmed + ' ').includes(' ' + b + ' '));
  const brandMatches = wantedBrand ? products.filter(p => normalizeText(p.brand) === wantedBrand) : products;
  const scopedProducts = requiredType
    ? brandMatches.filter((product) => productMatchesLocalType(product, requiredType))
    : brandMatches;
  // Keep fuzzy fallback available when a category word itself is misspelled.
  const searchableProducts = requiredType && scopedProducts.length ? scopedProducts : brandMatches;

  // Priority 2: Fuse.js ranked fuzzy search across combined identity, brand, name, subcategory, actives
  const searchable = searchableProducts.map((p) => ({
    product: p,
    barcode: extractGtinFromProduct(p) ?? '',
    fullText: normalizeText([p.brand, p.name, p.subcategory, p.quantity].join(' ')),
    brand: normalizeText(p.brand),
    id: p.id,
    name: p.name,
    subcategory: p.subcategory,
    ingredients: p.keyIngredients.join(' '),
  }));

  const fuse = new Fuse(searchable, {
    includeScore: true,
    // Beauty ingredient names are often misspelled by one character (e.g.
    // "niaciamide"); allow a little more fuzz while retaining ranked matches.
    threshold: 0.5,
    ignoreLocation: true,
    keys: [
      { name: 'barcode', weight: 0.35 },
      { name: 'fullText', weight: 0.3 },
      { name: 'brand', weight: 0.15 },
      { name: 'name', weight: 0.12 },
      { name: 'ingredients', weight: 0.05 },
      { name: 'subcategory', weight: 0.03 },
    ],
  });

  const fuseHits = fuse.search(trimmed).map((r) => r.item.product);
  if (fuseHits.length > 0) {
    const queryTokens = tokenizeSignificant(trimmed);
    return fuseHits.sort((a, b) => {
      const score = (p: Product) => {
        const name = normalizeText(p.name), brand = normalizeText(p.brand);
        const exactName = name.includes(trimmed) ? 4 : 0;
        const brandHit = brand && trimmed.includes(brand) ? 3 : 0;
        const categoryHit = requiredType && productMatchesLocalType(p, requiredType) ? 2 : 0;
        const ingredientHits = queryTokens.filter(t => p.keyIngredients.some(i => normalizeText(i).includes(t))).length;
        return exactName + brandHit + categoryHit + ingredientHits * 0.1;
      };
      return score(b) - score(a);
    });
  }

  // Fallback token-intersection ranking for multi-word out-of-order queries
  const tokens = tokenizeSignificant(trimmed);
  if (tokens.length === 0) return [];
  return searchableProducts
    .map((p) => {
      const hay = normalizeText(`${p.brand} ${p.name} ${p.subcategory} ${p.keyIngredients.join(' ')}`);
      const matched = tokens.filter((t) => hay.includes(t)).length;
      return { product: p, score: matched / tokens.length };
    })
    .filter((row) => row.score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .map((row) => row.product);
}

export function checkCompareCompatibility(productA: Product, productB: Product): {
  sizeCompatible: boolean;
  unitSame: boolean;
  categorySame: boolean;
  warnings: string[];
} {
  const warnings: string[] = [];
  const sizeA = parseQuantityUnit(productA.quantity);
  const sizeB = parseQuantityUnit(productB.quantity);
  const categorySame = productA.category === productB.category;

  if (!categorySame) {
    warnings.push(`Different categories (${productA.category} vs ${productB.category}).`);
  }

  let sizeCompatible = true;
  let unitSame = true;

  if (sizeA && sizeB) {
    if (sizeA.unit !== sizeB.unit) {
      unitSame = false;
      sizeCompatible = false;
      warnings.push(`Incompatible measurement units (${sizeA.raw} vs ${sizeB.raw}).`);
    } else if (Math.abs(sizeA.amount - sizeB.amount) / Math.max(sizeA.amount, sizeB.amount) > 0.25) {
      sizeCompatible = false;
      warnings.push(
        `Different pack sizes (${sizeA.raw} vs ${sizeB.raw}) — use ₹ per ${sizeA.unit} for fair comparison.`
      );
    }
  } else {
    warnings.push('One or both products lack structured numeric pack size data.');
  }

  return { sizeCompatible, unitSame, categorySame, warnings };
}

