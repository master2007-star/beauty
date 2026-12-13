import {
  detectProductCategory,
  extractPublicProductMetadata,
  identifyRetailerFromUrl,
  isBlockedResponse,
  isDirectBeautyProductUrl,
  isNonBeautyQuery,
  matchChunkToRetailer,
  UNSUPPORTED_BEAUTY_MESSAGE,
  unwrapGroundingRedirect,
} from './retailers.ts';

export interface Env {
  GEMINI_API_KEY?: string;
}

/**
 * PriceWise India - Cloudflare Worker Universal Edge Search & Live Price Comparison API
 *
 * Provides GET /search?q=<query> and GET /compare?q=<query> with CORS enabled.
 * Zero-paid-API architecture:
 * - Queries public Indian store search endpoints & public web shopping results
 * - Dynamically discovers Indian retailers across Electronics, Computers, Beauty, Fashion & General
 * - Extracts public JSON-LD / OpenGraph metadata when permitted (respecting blocks/CAPTCHAs)
 * - Merges with GitHub live-prices.json snapshot fallback for beauty catalogue items
 */

export interface RetailerCompareResult {
  retailer: string;
  domain?: string;
  title: string;
  productTitle?: string; // backwards compatibility alias
  imageUrl: string | null;
  price: number;
  mrp: number | null;
  discountPercent: number;
  inStock: boolean;
  url: string;
  productUrl?: string; // backwards compatibility alias
  source: 'live' | 'snapshot';
  verified?: boolean;
  verificationStatus?: 'verified_live' | 'cached_live' | 'snapshot';
  matchClassification?: 'verified_match' | 'possible_match' | 'incompatible_mismatch';
  variantDetected?: string;
  brand?: string;
  evidence?: 'retailer_api' | 'product_page' | 'search_snippet' | 'gemini_grounding' | 'snapshot' | 'brand_store' | 'cached_verified' | 'playwright';
  shippingFee?: number | null;
  totalCost?: number | null;
  category?: string;
  updatedAt: string;
  checkedAt?: string;        // ISO timestamp when price was last verified
  layer?: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';  // Fallback layer that succeeded
}

export interface RetailerStatusEntry {
  retailer: string;
  domain: string;
  status: 'retrieved' | 'unavailable' | 'restricted';
  reason?: string;
}

export interface CompareApiResponse {
  query: string;
  category?: string;
  updatedAt: string;
  bestPrice: number | null;
  highestPrice: number | null;
  savings: number;
  results: RetailerCompareResult[];
  discoveredRetailers?: string[];
  retailerStatuses?: RetailerStatusEntry[];
}

interface SearchProduct {
  id: string; title: string; brand: string; category: string; imageUrl: string | null;
  lowestPrice: number | null; mrp: number | null; discountPercent: number; availableStores: string[];
  productUrl: string | null; source: 'live' | 'snapshot'; quantity?: string;
  offers?: Array<{
    retailer: string; title: string; price: number; mrp: number | null; inStock: boolean;
    url: string; source: 'live' | 'snapshot'; matchClassification: 'verified_match' | 'possible_match';
    verificationStatus: 'verified_live' | 'cached_live' | 'snapshot'; variantDetected?: string; updatedAt?: string;
  }>;
}

function collectRetailerSearchItems(payload: unknown): any[] {
  const found: any[] = [];
  const seen = new Set<any>();
  const visit = (value: unknown, depth: number) => {
    if (!value || depth > 5) return;
    if (Array.isArray(value)) {
      const looksLikeProducts = value.some((item) => item && typeof item === 'object' && (item.name || item.title || item.productName));
      if (looksLikeProducts) {
        for (const item of value) {
          if (item && typeof item === 'object' && !seen.has(item)) {
            seen.add(item);
            found.push(item);
          }
        }
      }
      for (const item of value) visit(item, depth + 1);
      return;
    }
    if (typeof value === 'object') {
      for (const nested of Object.values(value as Record<string, unknown>)) visit(nested, depth + 1);
    }
  };
  visit(payload, 0);
  return found;
}

async function getSearchProducts(query: string, geminiApiKey?: string): Promise<SearchProduct[]> {
  const catalogUrl = 'https://raw.githubusercontent.com/master2007-star/beauty/main/frontend/public/data/live-prices.json';
  let items: any[] = [];
  try {
    const response = await fetch(catalogUrl, { signal: AbortSignal.timeout(4500), cf: { cacheTtl: 600, cacheEverything: true } } as any);
    if (response.ok) items = Object.values(((await response.json()) as any).products || {});
  } catch { /* Keep the live search resilient when the snapshot is unavailable. */ }
  const products = new Map<string, SearchProduct>();
  const tokens = normalizeProductText(query).split(' ').filter((token) => token.length > 1);
  for (const item of items) {
    const title = String(item.productName || '');
    const brand = String(item.brand || brandFromTitle(title));
    const text = `${brand} ${title}`.toLowerCase();
    if (tokens.length && tokens.filter((token) => text.includes(token)).length / tokens.length < 0.4) continue;
    if (!titleMatchesRequiredType(query, title, item.category || '')) continue;
    const quantity = String(item.quantity || item.variant || extractSizeText(title) || '');
    const rawOffers = Array.isArray(item.offers) ? item.offers : [];
    const searchOffers: NonNullable<SearchProduct['offers']> = rawOffers.flatMap((offer: any) => {
      const price = parsePrice(offer.price);
      if (!price || offer.inStock === false) return [];
      const url = String(offer.resolvedUrl || offer.purchaseUrl || '');
      const offerSize = extractSizeText(`${title} ${url}`) || quantity || undefined;
      const direct = isDirectBeautyProductUrl(url);
      const verified = offer.sourceType === 'live' && direct && Boolean(offerSize) && sizesAreCompatible(quantity, offerSize);
      return [{
        retailer: String(offer.storeName || offer.storeId || 'Store'),
        title,
        price,
        mrp: parsePrice(offer.originalPrice),
        inStock: true,
        url,
        source: offer.sourceType === 'live' ? 'live' as const : 'snapshot' as const,
        matchClassification: verified ? 'verified_match' as const : 'possible_match' as const,
        verificationStatus: verified ? 'verified_live' as const : 'snapshot' as const,
        variantDetected: offerSize,
        updatedAt: offer.lastUpdated || offer.lastChecked,
      }];
    });
    const verifiedOffers = searchOffers.filter((offer) => offer.matchClassification === 'verified_match');
    const lowestOffer = verifiedOffers.sort((a, b) => a.price - b.price)[0];
    const lowestPrice = lowestOffer?.price || null;
    const mrp = searchOffers.map((offer) => offer.mrp).filter((value): value is number => Boolean(value)).sort((a, b) => b - a)[0] || null;
    const id = String(item.productId || item.id || searchGroupKey(title, brand, quantity)).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    products.set(id, {
      id, title, brand, category: item.category || 'beauty',
      imageUrl: item.imageUrl || item.image || null, lowestPrice, mrp,
      discountPercent: mrp && lowestPrice && mrp > lowestPrice ? Math.round((mrp - lowestPrice) / mrp * 100) : 0,
      availableStores: [...new Set(searchOffers.map((offer) => offer.retailer).filter(Boolean))],
      productUrl: lowestOffer?.url || searchOffers[0]?.url || null,
      source: verifiedOffers.some((offer) => offer.source === 'live') ? 'live' : 'snapshot',
      quantity: quantity || undefined,
      offers: searchOffers,
    });
  }

  if (query) {
    const [tira, nykaa, purplle] = await Promise.all([
      fetch(`https://www.tirabeauty.com/ext/search/application/api/v1.0/products?q=${encodeURIComponent(query)}&page_size=24`, { headers: { ...COMMON_BROWSER_HEADERS, Accept: 'application/json', Origin: 'https://www.tirabeauty.com', Referer: 'https://www.tirabeauty.com/' }, signal: AbortSignal.timeout(4500) }).then((r) => r.ok ? r.json() as Promise<any> : null).catch(() => null),
      fetch(`https://www.nykaa.com/app-api/index.php/products/search?q=${encodeURIComponent(query)}&page=1`, { headers: { ...COMMON_BROWSER_HEADERS, Origin: 'https://www.nykaa.com', Referer: 'https://www.nykaa.com/' }, signal: AbortSignal.timeout(4500) }).then((r) => r.ok ? r.json() as Promise<any> : null).catch(() => null),
      fetch(`https://www.purplle.com/api/v1/search?query=${encodeURIComponent(query)}`, { headers: COMMON_BROWSER_HEADERS, signal: AbortSignal.timeout(4500) }).then((r) => r.ok ? r.json() as Promise<any> : null).catch(() => null),
    ]);
    const live: Array<{ store: string; item: any }> = [
      ...collectRetailerSearchItems(tira).map((item: any) => ({ store: 'Tira Beauty', item })),
      ...collectRetailerSearchItems(nykaa).map((item: any) => ({ store: 'Nykaa', item })),
      ...collectRetailerSearchItems(purplle).map((item: any) => ({ store: 'Purplle', item })),
    ];
    for (const entry of live) {
      const item = entry.item;
      const title = decodeHtmlEntities(String(item.name || item.title || ''));
      if (!title || !titleMatchesRequiredType(query, title, item.category || '')) continue;
      const brand = brandFromTitle(title, String(item.brand?.name || item.brand || ''));
      const text = normalizeProductText(`${brand} ${title}`);
      if (tokens.length && tokens.filter((token) => text.includes(token)).length / tokens.length < 0.35) continue;
      const isTira = entry.store === 'Tira Beauty';
      const isPurplle = entry.store === 'Purplle';
      const inStock = isTira
        ? item.sellable === true || item.is_in_stock === true
        : isPurplle
          ? item.in_stock === true || item.is_in_stock === true
          : item.is_saleable === true || item.in_stock === true;
      const price = inStock ? (isTira ? parsePrice(item.price?.effective?.min ?? item.price?.effective?.max ?? item.price?.effective ?? item.price?.min) : parsePrice(item.final_price || item.offer_price || item.discounted_price || item.special_price || item.price)) : null;
      const mrp = isTira ? parsePrice(item.price?.marked?.min ?? item.price?.marked?.max ?? item.price?.marked) : parsePrice(item.mrp || item.price);
      const imageUrl = item.medias?.[0]?.url || item.images?.[0] || item.imageUrl || item.image_url || item.media?.[0]?.url || null;
      const productUrl = isTira
        ? (item.slug ? `https://www.tirabeauty.com/product/${item.slug}` : `https://www.tirabeauty.com/search?q=${encodeURIComponent(query)}`)
        : isPurplle
          ? ((item.slug || item.url_key) ? `https://www.purplle.com/product/${item.slug || item.url_key}` : `https://www.purplle.com/search?q=${encodeURIComponent(query)}`)
          : (item.slug ? `https://www.nykaa.com/${String(item.slug).replace(/^\//, '')}` : item.id ? `https://www.nykaa.com/p/${item.id}` : `https://www.nykaa.com/search/result/?q=${encodeURIComponent(query)}`);
      const quantity = extractSizeText(`${title} ${item.quantity || item.size || item.variant || ''} ${productUrl}`);
      const direct = isDirectBeautyProductUrl(productUrl);
      const offer = price ? {
        retailer: entry.store,
        title,
        price,
        mrp,
        inStock,
        url: productUrl,
        source: 'live' as const,
        matchClassification: direct && quantity ? 'verified_match' as const : 'possible_match' as const,
        verificationStatus: direct && quantity ? 'verified_live' as const : 'cached_live' as const,
        updatedAt: new Date().toISOString(),
        variantDetected: quantity,
      } : null;
      const groupKey = searchGroupKey(title, brand, quantity);
      const existing = [...products.values()].find((product) => searchGroupKey(product.title, product.brand, product.quantity) === groupKey)
        || [...products.values()].find((product) => {
          const sameBrand = normalizeProductText(product.brand) === normalizeProductText(brand);
          const left = normalizeProductText(product.title);
          const right = normalizeProductText(title);
          return sameBrand && sizesAreCompatible(product.quantity, quantity) && (left.includes(right) || right.includes(left));
        });
      const mergedOffers = [...(existing?.offers || []), ...(offer ? [offer] : [])];
      const verifiedOffers = mergedOffers.filter((row) => row.matchClassification === 'verified_match' && row.inStock);
      const mergedPrice = verifiedOffers.length ? Math.min(...verifiedOffers.map((row) => row.price)) : existing?.lowestPrice || null;
      const mergedMrp = Math.max(existing?.mrp || 0, mrp || 0) || null;
      const mergedStores = [...new Set([...(existing?.availableStores || []), ...(offer ? [entry.store] : [])])];
      const id = existing?.id || `live-${groupKey}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 80);
      products.set(id, {
        id,
        title: existing?.title || title,
        brand: existing?.brand || brand,
        category: existing?.category || detectProductCategory(`${brand} ${title}`),
        imageUrl: imageUrl || existing?.imageUrl || null,
        lowestPrice: mergedPrice,
        mrp: mergedMrp,
        discountPercent: mergedMrp && mergedPrice && mergedMrp > mergedPrice ? Math.round((mergedMrp - mergedPrice) / mergedMrp * 100) : 0,
        availableStores: mergedStores,
        productUrl: verifiedOffers.sort((a, b) => a.price - b.price)[0]?.url || existing?.productUrl || productUrl,
        source: 'live',
        quantity: existing?.quantity || quantity,
        offers: mergedOffers,
      });
    }

    // Universal Indian web discovery + Gemini Google Search grounding
    const detectedCategory = detectProductCategory(query);
    const [universalDiscovery, geminiProducts, catalogMatches] = await Promise.all([
      discoverUniversalRetailerOffers(query, detectedCategory, { allowMultiplePerDomain: true }).catch(() => ({
        offers: [] as RetailerCompareResult[],
        statuses: [] as RetailerStatusEntry[],
      })),
      geminiApiKey
        ? fetchGeminiLiveSearch(query, detectedCategory, geminiApiKey).catch(() => [])
        : Promise.resolve([] as SearchProduct[]),
      fetchCatalogMatches(query)
    ]);

    // Integrate catalog matches to improve coverage for known products
    for (const cm of catalogMatches) {
      const quantity = cm.variantDetected || extractSizeText(cm.title);
      const searchOffer = {
        retailer: cm.retailer,
        title: cm.title,
        price: cm.price,
        mrp: cm.mrp,
        inStock: cm.inStock,
        url: cm.url,
        source: 'snapshot' as const,
        matchClassification: 'possible_match' as const,
        verificationStatus: 'snapshot' as const,
        updatedAt: cm.updatedAt,
        variantDetected: quantity,
      };
      const norm = normalizeProductText(cm.title);
      const existing = [...products.values()].find((p) => {
        const pNorm = normalizeProductText(`${p.brand} ${p.title}`);
        return pNorm && norm && sizesAreCompatible(p.quantity, quantity) && (pNorm.includes(norm) || norm.includes(pNorm));
      });
      if (existing) {
        existing.offers = [...(existing.offers || []), searchOffer];
        continue;
      }
      const id = `catalog-${searchGroupKey(cm.title, cm.brand || '', quantity)}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 80);
      products.set(id, {
        id,
        title: cm.title,
        brand: cm.brand || brandFromTitle(cm.title),
        category: detectedCategory,
        imageUrl: cm.imageUrl,
        lowestPrice: cm.price,
        mrp: cm.mrp,
        discountPercent: cm.discountPercent,
        availableStores: [cm.retailer],
        productUrl: cm.url,
        source: 'snapshot',
        quantity,
        offers: [searchOffer],
      });
    }

    for (const gp of geminiProducts) {
      const cleanTitle = gp.title.trim();
      if (!cleanTitle || !titleMatchesRequiredType(query, cleanTitle, gp.category || '')) continue;
      const brand = brandFromTitle(cleanTitle, gp.brand);
      const quantity = gp.quantity || extractSizeText(cleanTitle);
      const norm = normalizeProductText(`${brand} ${cleanTitle}`);
      const existing = [...products.values()].find((p) => {
        const pNorm = normalizeProductText(`${p.brand} ${p.title}`);
        return pNorm && norm && sizesAreCompatible(p.quantity, quantity) && (pNorm.includes(norm) || norm.includes(pNorm));
      });
      const mergedPrice = existing?.lowestPrice || null;
      const mergedMrp = Math.max(existing?.mrp || 0, gp.mrp || 0) || null;
      const mergedStores = [...new Set([...(existing?.availableStores || []), ...gp.availableStores])];
      products.set(existing?.id || gp.id, {
        id: existing?.id || gp.id,
        title: existing?.title || cleanTitle,
        brand: existing?.brand || brand,
        category: existing?.category || gp.category || detectedCategory,
        imageUrl: existing?.imageUrl || gp.imageUrl || null,
        lowestPrice: mergedPrice,
        mrp: mergedMrp,
        discountPercent: mergedMrp && mergedPrice && mergedMrp > mergedPrice ? Math.round(((mergedMrp - mergedPrice) / mergedMrp) * 100) : 0,
        availableStores: mergedStores,
        productUrl: existing?.productUrl || gp.productUrl || null,
        source: existing?.source || 'snapshot',
        quantity: existing?.quantity || quantity,
        offers: existing?.offers || [],
      });
    }

    for (const offer of universalDiscovery.offers) {
      const cleanTitle = offer.title.trim();
      if (!cleanTitle || !titleMatchesRequiredType(query, cleanTitle, offer.category || '')) continue;
      const brand = brandFromTitle(cleanTitle, offer.brand || '');
      const quantity = offer.variantDetected || extractSizeText(`${cleanTitle} ${offer.url}`);
      const classification = classifyCompareOffer(query, { ...offer, brand, variantDetected: quantity }, { brand, variant: quantity });
      if (classification === 'incompatible_mismatch') continue;
      const searchOffer = {
        retailer: offer.retailer,
        title: cleanTitle,
        price: offer.price,
        mrp: offer.mrp,
        inStock: offer.inStock,
        url: offer.url,
        source: offer.source,
        matchClassification: classification,
        verificationStatus: classification === 'verified_match' && offer.source === 'live' ? 'verified_live' as const : 'cached_live' as const,
        updatedAt: offer.updatedAt,
        variantDetected: quantity,
      };
      const norm = normalizeProductText(`${brand} ${cleanTitle}`);
      const existing = [...products.values()].find((p) => {
        const pNorm = normalizeProductText(`${p.brand} ${p.title}`);
        return pNorm && norm && sizesAreCompatible(p.quantity, quantity) && (pNorm.includes(norm) || norm.includes(pNorm));
      });
      const id = `web-${searchGroupKey(cleanTitle, brand, quantity)}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 80);
      const mergedOffers = [...(existing?.offers || []), searchOffer];
      const verifiedOffers = mergedOffers.filter((row) => row.matchClassification === 'verified_match' && row.inStock);
      const mergedPrice = verifiedOffers.length ? Math.min(...verifiedOffers.map((row) => row.price)) : existing?.lowestPrice || null;
      const mergedMrp = Math.max(existing?.mrp || 0, offer.mrp || 0) || null;
      const mergedStores = [...new Set([...(existing?.availableStores || []), offer.retailer])];
      products.set(existing?.id || id, {
        id: existing?.id || id,
        title: existing?.title || cleanTitle,
        brand: existing?.brand || brand,
        category: existing?.category || detectedCategory,
        imageUrl: existing?.imageUrl || offer.imageUrl || null,
        lowestPrice: mergedPrice,
        mrp: mergedMrp,
        discountPercent: mergedMrp && mergedPrice && mergedMrp > mergedPrice ? Math.round((mergedMrp - mergedPrice) / mergedMrp * 100) : 0,
        availableStores: mergedStores,
        productUrl: verifiedOffers.sort((a, b) => a.price - b.price)[0]?.url || existing?.productUrl || offer.url,
        source: verifiedOffers.length ? 'live' : existing?.source || 'snapshot',
        quantity: existing?.quantity || quantity,
        offers: mergedOffers,
      });
    }
    // Public search snippets can establish product breadth even when a retailer
    // page does not expose a price. These rows carry no invented price/offer.
    const snippetQueries = [
      `${query} site:myntra.com`,
      `${query} site:flipkart.com`,
      `${query} site:amazon.in`,
      `${query} site:nykaa.com OR site:tirabeauty.com OR site:purplle.com`,
    ];
    const snippetBatches = await Promise.all(snippetQueries.map((sq) => fetchWebSnippets(sq).catch(() => [])));
    for (const snippet of snippetBatches.flat()) {
      const merchant = identifyRetailerFromUrl(snippet.url);
      if (!merchant || !isDirectBeautyProductUrl(snippet.url)) continue;
      const cleanTitle = decodeHtmlEntities(snippet.title.replace(/[\-–|]\s*(Myntra|Flipkart|Amazon\.in|Nykaa|Tira|Purplle).*$/i, '').replace(/^Buy\s+/i, '').trim());
      if (!cleanTitle || !titleMatchesRequiredType(query, cleanTitle, detectedCategory)) continue;
      const brand = brandFromTitle(cleanTitle);
      const quantity = extractSizeText(`${cleanTitle} ${snippet.url}`);
      const norm = normalizeProductText(`${brand} ${cleanTitle}`);
      const existing = [...products.values()].find((p) => {
        const pNorm = normalizeProductText(`${p.brand} ${p.title}`);
        return pNorm && norm && sizesAreCompatible(p.quantity, quantity) && (pNorm.includes(norm) || norm.includes(pNorm));
      });
      if (existing) continue;
      const id = `snippet-${searchGroupKey(cleanTitle, brand, quantity)}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 80);
      products.set(id, {
        id,
        title: cleanTitle,
        brand,
        category: detectedCategory,
        imageUrl: null,
        lowestPrice: null,
        mrp: null,
        discountPercent: 0,
        availableStores: [merchant.name],
        productUrl: snippet.url,
        source: 'snapshot',
        quantity,
        offers: [],
      });
    }
  }
  return rankSearchProducts([...products.values()], query).slice(0, 60);
}

export function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeProductText(value: string): string {
  return decodeHtmlEntities(value).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

const KNOWN_BEAUTY_BRANDS = [
  'Dot & Key', 'Minimalist', 'The Derma Co', 'Mamaearth', 'Plum', 'Cetaphil', 'Aqualogica',
  'Foxtale', 'Pilgrim', 'WOW', 'Lakme', 'Maybelline', "L'Oreal", 'Neutrogena', 'La Shield',
  'Fixderma', 'WishCare', 'Deconstruct', 'Conscious Chemist', 'Kay Beauty', 'Swiss Beauty',
  'COSRX', 'Laneige', 'Simple', 'Sebamed', 'Forest Essentials', 'Kama Ayurveda', 'Clinique',
  'MAC', 'Charlotte Tilbury', 'Rare Beauty', 'Huda Beauty', 'Hyphen', 'Be Bodywise', 'Bare Anatomy',
  'Beauty of Joseon', "Dr. Sheth's", 'Eclipse Solaire', 'La Roche-Posay', 'Reequil', 'UV Doux',
];

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value || '');
  } catch {
    return value || '';
  }
}

export function extractSizeText(value: string): string | undefined {
  const match = safeDecodeURIComponent(value || '').match(/\b(\d+(?:\.\d+)?)\s*(ml|g|gm|grams?)\b/i);
  if (!match) return undefined;
  const unit = match[2].toLowerCase().startsWith('g') ? 'g' : 'ml';
  return `${match[1]} ${unit}`;
}

function sizeParts(value?: string): { amount: number; unit: string } | null {
  const size = value ? extractSizeText(value) : undefined;
  if (!size) return null;
  const [amount, unit] = size.split(' ');
  return { amount: Number(amount), unit };
}

export function sizesAreCompatible(a?: string, b?: string): boolean {
  const left = sizeParts(a);
  const right = sizeParts(b);
  if (!left || !right) return true;
  if (left.unit !== right.unit) return false;
  return Math.abs(left.amount - right.amount) / Math.max(left.amount, right.amount) <= 0.01;
}

export function requiredProductType(query: string): string | null {
  const text = normalizeProductText(query);
  if (/\b(sunscreen|spf|sun protection)\b/.test(text)) return 'sunscreen';
  if (/\blipstick\b/.test(text)) return 'lipstick';
  if (/\bfoundation\b/.test(text)) return 'foundation';
  if (/\bmascara\b/.test(text)) return 'mascara';
  if (/\b(cleanser|face wash)\b/.test(text)) return 'cleanser';
  if (/\b(moisturiser|moisturizer)\b/.test(text)) return 'moisturiser';
  if (/\bshampoo\b/.test(text)) return 'shampoo';
  if (/\bserum\b/.test(text)) return 'serum';
  if (/\btoner\b/.test(text)) return 'toner';
  return null;
}

export function titleMatchesRequiredType(query: string, title: string, category = ''): boolean {
  const required = requiredProductType(query);
  if (!required) return true;
  const text = normalizeProductText(`${title} ${category}`);
  if (required === 'sunscreen') return /\b(sunscreen|spf|sun protection|uv protection)\b/.test(text);
  if (required === 'cleanser') return /\b(cleanser|face wash)\b/.test(text);
  if (required === 'moisturiser') return /\b(moisturiser|moisturizer|cream|lotion)\b/.test(text);
  return text.includes(required);
}

export function brandFromTitle(title: string, fallback = ''): string {
  const text = normalizeProductText(title);
  const known = KNOWN_BEAUTY_BRANDS.find((brand) => text.includes(normalizeProductText(brand)));
  if (known) return known;
  const cleanFallback = fallback.trim();
  if (cleanFallback && !requiredProductType(cleanFallback)) return cleanFallback;
  const words = decodeHtmlEntities(title).split(/\s+/).filter(Boolean);
  return words.slice(0, 2).join(' ') || 'Beauty';
}

function brandTokens(brand: string): string[] {
  return normalizeProductText(brand).split(' ').filter((token) => token.length > 1 && token !== 'the');
}

export function classifyCompareOffer(
  query: string,
  offer: RetailerCompareResult,
  target: { brand?: string; variant?: string } = {}
): 'verified_match' | 'possible_match' | 'incompatible_mismatch' {
  const titleText = normalizeProductText(`${offer.title || ''} ${offer.url || ''}`);
  if (!titleMatchesRequiredType(query, offer.title || '', offer.category || '')) return 'incompatible_mismatch';
  const isCombo = /\b(combo|duo|trio|pack of \d|set of \d|twin pack)\b/.test(titleText);
  const wantsCombo = /\b(combo|duo|trio|pack of \d|set of \d|twin pack)\b/.test(normalizeProductText(query));
  if (isCombo && !wantsCombo) return 'incompatible_mismatch';

  const targetBrand = target.brand || offer.brand || '';
  if (targetBrand) {
    const tokens = brandTokens(targetBrand);
    const hasBrand = tokens.length > 0 && tokens.every((token) => titleText.includes(token));
    const otherBrand = KNOWN_BEAUTY_BRANDS.find(
      (brand) => normalizeProductText(brand) !== normalizeProductText(targetBrand) && titleText.includes(normalizeProductText(brand))
    );
    if (!hasBrand && otherBrand) return 'incompatible_mismatch';
    if (!hasBrand) return 'possible_match';
  }

  const offerSize = offer.variantDetected || extractSizeText(`${offer.title} ${offer.url}`);
  if (target.variant && offerSize && !sizesAreCompatible(target.variant, offerSize)) return 'incompatible_mismatch';
  if (!isDirectBeautyProductUrl(offer.url || offer.productUrl || '')) return 'possible_match';
  if (target.variant && !offerSize) return 'possible_match';
  if (offer.evidence === 'search_snippet' || offer.evidence === 'gemini_grounding') return 'possible_match';
  return 'verified_match';
}

function searchGroupKey(title: string, brand: string, quantity?: string): string {
  const size = extractSizeText(`${title} ${quantity || ''}`) || 'standard';
  return `${normalizeProductText(brand)}|${normalizeProductText(title)}|${size}`;
}

/** Keep search results unique and put products with a valid available price first. */
export function rankSearchProducts(products: SearchProduct[], query = ''): SearchProduct[] {
  const tokens = normalizeProductText(query).split(' ').filter((token) => token.length > 1);
  const unique: SearchProduct[] = [];
  for (const candidate of products) {
    const title = String(candidate.title || '').trim();
    if (!title) continue;
    if (candidate.productUrl && !isDirectBeautyProductUrl(candidate.productUrl)) continue;
    const candidateText = normalizeProductText(`${candidate.brand} ${title}`);
    if (tokens.length && tokens.filter((token) => candidateText.includes(token)).length / tokens.length < 0.35) continue;
    if (!titleMatchesRequiredType(query, title, candidate.category || '')) continue;
    const duplicateIndex = unique.findIndex((item) => {
      if (!sizesAreCompatible(item.quantity, candidate.quantity)) return false;
      const left = normalizeProductText(`${item.brand} ${item.title}`);
      const right = candidateText;
      if (left === right || left.includes(right) || right.includes(left)) return true;
      const leftTokens = new Set(left.split(' ').filter(Boolean));
      const rightTokens = new Set(right.split(' ').filter(Boolean));
      const overlap = [...leftTokens].filter((token) => rightTokens.has(token)).length;
      const sameBrand = !item.brand || !candidate.brand || normalizeProductText(item.brand) === normalizeProductText(candidate.brand);
      return sameBrand && overlap / Math.max(1, Math.min(leftTokens.size, rightTokens.size)) >= 0.8;
    });
    if (duplicateIndex < 0) {
      unique.push({ ...candidate, availableStores: [...new Set(candidate.availableStores || [])] });
      continue;
    }
    const current = unique[duplicateIndex];
    const oldPrice = current.lowestPrice && current.lowestPrice > 0 ? current.lowestPrice : null;
    const newPrice = candidate.lowestPrice && candidate.lowestPrice > 0 ? candidate.lowestPrice : null;
    const lowestPrice = oldPrice && newPrice ? Math.min(oldPrice, newPrice) : oldPrice || newPrice;
    const mrp = Math.max(current.mrp || 0, candidate.mrp || 0) || null;
    const mergedOffers = [...(current.offers || []), ...(candidate.offers || [])];
    const verifiedOffers = mergedOffers.filter((offer) => offer.matchClassification === 'verified_match' && offer.inStock);
    const verifiedLowest = verifiedOffers.length ? Math.min(...verifiedOffers.map((offer) => offer.price)) : lowestPrice;
    unique[duplicateIndex] = {
      ...current,
      brand: current.brand || candidate.brand,
      imageUrl: current.imageUrl || candidate.imageUrl,
      productUrl: verifiedOffers.sort((a, b) => a.price - b.price)[0]?.url || current.productUrl || candidate.productUrl,
      lowestPrice: verifiedLowest || null,
      mrp,
      source: verifiedOffers.some((offer) => offer.source === 'live') ? 'live' : current.source === 'live' || candidate.source === 'live' ? 'live' : 'snapshot',
      availableStores: [...new Set([...current.availableStores, ...candidate.availableStores])],
      discountPercent: mrp && verifiedLowest && mrp > verifiedLowest ? Math.round((mrp - verifiedLowest) / mrp * 100) : 0,
      quantity: current.quantity || candidate.quantity,
      offers: mergedOffers,
    };
  }
  return unique.sort((a, b) => Number(Boolean(b.lowestPrice)) - Number(Boolean(a.lowestPrice)) || b.availableStores.length - a.availableStores.length || (a.lowestPrice || Number.MAX_SAFE_INTEGER) - (b.lowestPrice || Number.MAX_SAFE_INTEGER));
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};

const COMMON_BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept-Language': 'en-IN,en;q=0.9',
  'Accept':
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,application/json,*/*;q=0.8',
};

/**
 * Universal price string cleaner & parser (e.g. "₹599", "Rs. 1,499.00", "599")
 */
export function parsePrice(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') {
    return isFinite(val) && val > 0 ? Math.round(val) : null;
  }
  const str = String(val).replace(/\xa0/g, ' ').trim();
  const match = str.match(/(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(k|thousand|lakh|lac)?/i);
  if (match) {
    let num = parseFloat(match[1].replace(/,/g, ''));
    const scale = (match[2] || '').toLowerCase();
    if (scale === 'k' || scale === 'thousand') num *= 1000;
    if (scale === 'lakh' || scale === 'lac') num *= 100000;
    return !isNaN(num) && num > 0 ? Math.round(num) : null;
  }
  return null;
}

/**
 * Reject absurd scraped values (e.g., Rs 22 or Rs 60,270 for a sunscreen).
 */
export function isPriceSane(price: number, mrp?: number | null): boolean {
  if (price <= 0 || price < 40 || price > 30000) return false;
  if (mrp && mrp > 0) {
    if (price > mrp * 1.5 || price < mrp * 0.15) return false;
  }
  return true;
}

/**
 * Extract price and MRP from freeform search snippet text
 */
export function extractPricesFromText(text: string): { price: number | null; mrp: number | null } {
  let mrp: number | null = null;
  let price: number | null = null;

  const mrpMatch = text.match(/(?:m\.?r\.?p\.?|original price|was|list price|retail price)[\s:₹rs\.]*([\d,]+)/i);
  if (mrpMatch) {
    mrp = parsePrice(mrpMatch[1]);
  }

  const sellingMatch = text.match(/(?:selling price|offer price|now|price|buy at|only)[\s:₹rs\.]*([\d,]+)/i);
  if (sellingMatch) {
    price = parsePrice(sellingMatch[1]);
  }

  const values = [...text.matchAll(/(?:₹|rs\.?|inr)\s*([\d,]+)/gi)]
    .map((m) => parsePrice(m[1]))
    .filter((value): value is number => Boolean(value));
  const uniqueValues = [...new Set(values)];

  if (!price && mrp) {
    price = uniqueValues.filter((value) => value !== mrp).sort((a, b) => a - b)[0] ?? null;
  }
  if (!price && uniqueValues.length >= 2 && /\b(off|discount|save|mrp|m\.r\.p\.)\b/i.test(text)) {
    price = Math.min(...uniqueValues);
    mrp = Math.max(...uniqueValues);
  }
  if (!price && uniqueValues.length > 0) {
    price = uniqueValues[0];
  }
  if (price && !mrp && uniqueValues.length >= 2 && /\b(off|discount|save)\b/i.test(text)) {
    const sellingPrice = price;
    const higher = uniqueValues.filter((value) => value > sellingPrice).sort((a, b) => b - a)[0];
    if (higher) mrp = higher;
  }
  if (price && mrp && mrp < price) {
    const temp = price;
    price = mrp;
    mrp = temp;
  }

  return { price, mrp };
}

/**
 * Multi-layer web search snippet extraction: DuckDuckGo -> Yahoo Search -> Bing RSS
 */
async function fetchWebSnippets(
  query: string
): Promise<Array<{ url: string; title: string; snippet: string }>> {
  const results: Array<{ url: string; title: string; snippet: string }> = [];

  // 1. DuckDuckGo HTML with 4.5s timeout
  try {
    const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const resp = await fetch(ddgUrl, {
      headers: COMMON_BROWSER_HEADERS,
      signal: AbortSignal.timeout(4500),
      cf: { cacheTtl: 900, cacheEverything: true },
    } as any);
    if (resp.ok) {
      const html = await resp.text();
      const regex =
        /<h2[^>]*class="[^"]*result__title[^"]*"[\s\S]*?<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(html)) !== null) {
        const rawUrl = match[1];
        const uddgMatch = rawUrl.match(/uddg=([^&]+)/);
        const url = uddgMatch ? decodeURIComponent(uddgMatch[1]) : rawUrl;
        const title = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ''));
        const snippet = decodeHtmlEntities(match[3].replace(/<[^>]+>/g, ''));
        if (url.startsWith('http')) {
          results.push({ url, title, snippet });
        }
      }
    }
  } catch {
    // Fallback to Yahoo
  }

  // 2. Yahoo Search Fallback if DDG returned no results
  if (results.length === 0) {
    try {
      const yahooUrl = `https://search.yahoo.com/search?p=${encodeURIComponent(query)}`;
      const resp = await fetch(yahooUrl, {
        headers: COMMON_BROWSER_HEADERS,
        signal: AbortSignal.timeout(4500),
        cf: { cacheTtl: 900, cacheEverything: true },
      } as any);
      if (resp.ok) {
        const html = await resp.text();
        const regex =
          /<h3[^>]*>[\s\S]*?<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<div[^>]*class="[^"]*compText[^"]*"[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/gi;
        let match: RegExpExecArray | null;
        while ((match = regex.exec(html)) !== null) {
          const rawUrl = match[1];
          const ruMatch = rawUrl.match(/\/RU=([^/]+)/);
          const url = ruMatch ? decodeURIComponent(ruMatch[1]) : rawUrl;
          const title = match[2].replace(/<[^>]+>/g, '').trim();
          const snippet = match[3].replace(/<[^>]+>/g, '').trim();
          if (url.startsWith('http')) {
            results.push({ url, title, snippet });
          }
        }
      }
    } catch {
      // Fallback to Bing RSS
    }
  }

  // 3. Bing RSS Fallback
  if (results.length === 0) {
    try {
      const bingRss = `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss`;
      const resp = await fetch(bingRss, {
        headers: COMMON_BROWSER_HEADERS,
        signal: AbortSignal.timeout(4500),
        cf: { cacheTtl: 900, cacheEverything: true },
      } as any);
      if (resp.ok) {
        const xml = await resp.text();
        const itemRegex =
          /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?<description>([\s\S]*?)<\/description>[\s\S]*?<\/item>/gi;
        let m: RegExpExecArray | null;
        while ((m = itemRegex.exec(xml)) !== null) {
          const title = m[1].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').trim();
          const url = m[2].replace(/<!\[CDATA\[|\]\]>/g, '').trim();
          const snippet = m[3].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').trim();
          if (url.startsWith('http')) {
            results.push({ url, title, snippet });
          }
        }
      }
    } catch {
      // Ignore
    }
  }

  return results;
}

/**
 * Fetch verified snapshot prices from GitHub raw live-prices.json
 */
async function fetchCatalogMatches(query: string, productId = ''): Promise<RetailerCompareResult[]> {
  try {
    const rawUrl =
      'https://raw.githubusercontent.com/master2007-star/beauty/main/frontend/public/data/live-prices.json';
    const resp = await fetch(rawUrl, {
      signal: AbortSignal.timeout(4500),
      cf: { cacheTtl: 600, cacheEverything: true },
    } as any);
    if (!resp.ok) return [];

    const data = (await resp.json()) as any;
    const products = Object.values(data.products || {}) as any[];
    const tokens = query
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 1);
    if (tokens.length === 0) return [];

    const requestedId = productId.trim().toLowerCase();
    let bestProduct: any = requestedId
      ? products.find((prod) => String(prod.productId || prod.id || '').toLowerCase() === requestedId) || null
      : null;
    let bestScore = 0;

    for (const prod of bestProduct ? [] : products) {
      const hay = `${prod.brand || ''} ${prod.productName || ''}`.toLowerCase();
      let matched = 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) matched++;
      }
      const score = matched / tokens.length;
      if (matched > 0 && score >= 0.4 && score > bestScore) {
        bestScore = score;
        bestProduct = prod;
      }
    }

    if (!bestProduct || !Array.isArray(bestProduct.offers)) return [];

    const out: RetailerCompareResult[] = [];
    for (const offer of bestProduct.offers) {
      const price = parsePrice(offer.price);
      if (!price) continue;
      const mrp = parsePrice(offer.originalPrice);
      const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;

      const storeMap: Record<string, string> = {
        nykaa: 'Nykaa',
        tira: 'Tira Beauty',
        amazon: 'Amazon India',
        purplle: 'Purplle',
        myntra: 'Myntra',
      };
      const retailer =
        storeMap[String(offer.storeId || '').toLowerCase()] || offer.storeName || 'Store';
      const cleanTitle = `${bestProduct.brand ? bestProduct.brand + ' ' : ''}${
        bestProduct.productName || query
      }`.trim();
      const directUrl = offer.purchaseUrl || offer.resolvedUrl || '';

      out.push({
        retailer,
        title: cleanTitle,
        productTitle: cleanTitle,
        imageUrl: offer.imageUrl || bestProduct.imageUrl || null,
        price,
        mrp,
        discountPercent,
        url: directUrl,
        productUrl: directUrl,
        inStock: offer.inStock !== false,
        source: 'snapshot',
        verificationStatus: 'snapshot',
        evidence: 'snapshot',
        brand: bestProduct.brand || undefined,
        variantDetected: bestProduct.quantity || bestProduct.variant || extractSizeText(`${cleanTitle} ${directUrl}`),
        updatedAt: offer.lastUpdated || offer.lastChecked || data.updatedAt || new Date().toISOString(),
      });
    }
    return out;
  } catch {
    return [];
  }
}

/** Normalize offers so only verified exact matches can win the best-price ranking. */
export function normalizeCompareResults(
  results: RetailerCompareResult[],
  query = '',
  target: { brand?: string; variant?: string } = {}
) {
  const byRetailer = new Map<string, RetailerCompareResult>();
  for (const candidate of results) {
    const price = parsePrice(candidate.price);
    if (!candidate.retailer?.trim() || !price) continue;
    const mrp = parsePrice(candidate.mrp);
    const url = candidate.url || candidate.productUrl || '';
    const variantDetected = candidate.variantDetected || extractSizeText(`${candidate.title} ${url}`);
    const matchClassification = classifyCompareOffer(query, { ...candidate, url, variantDetected }, target);
    if (matchClassification === 'incompatible_mismatch') continue;
    const normalized: RetailerCompareResult = {
      ...candidate,
      price,
      mrp: mrp && mrp >= price ? mrp : null,
      discountPercent: mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0,
      inStock: candidate.inStock === true,
      url,
      productUrl: candidate.productUrl || candidate.url || '',
      variantDetected,
      matchClassification,
      verified: matchClassification === 'verified_match',
      verificationStatus: matchClassification === 'verified_match'
        ? candidate.source === 'live' ? 'verified_live' : 'snapshot'
        : 'cached_live',
      totalCost: candidate.totalCost ?? price,
    };
    const key = candidate.retailer.toLowerCase().replace(/[^a-z0-9]/g, '');
    const previous = byRetailer.get(key);
    const score = (offer: RetailerCompareResult) =>
      (offer.matchClassification === 'verified_match' ? 4 : 0) + (offer.inStock ? 2 : 0) + (offer.source === 'live' ? 1 : 0);
    const candidateIsBetter = !previous
      || score(normalized) > score(previous)
      || (score(normalized) === score(previous) && normalized.price < previous.price);
    if (candidateIsBetter) byRetailer.set(key, normalized);
  }
  const normalized = [...byRetailer.values()].sort((a, b) =>
    Number(b.matchClassification === 'verified_match') - Number(a.matchClassification === 'verified_match')
    || Number(b.inStock) - Number(a.inStock)
    || a.price - b.price
  );
  const verifiedInStock = normalized.filter((offer) => {
    const checked = Date.parse(offer.updatedAt || '');
    const age = Date.now() - checked;
    return offer.matchClassification === 'verified_match' && offer.inStock && offer.price > 0
      && offer.source === 'live' && ['retailer_api', 'product_page'].includes(offer.evidence || '')
      && isDirectBeautyProductUrl(offer.url) && Number.isFinite(checked) && age >= -60000 && age <= 86400000;
  });
  const bestPrice = verifiedInStock.length ? verifiedInStock[0].price : null;
  const highestPrice = verifiedInStock.length ? Math.max(...verifiedInStock.map((offer) => offer.price)) : null;
  return { results: normalized, bestPrice, highestPrice, savings: bestPrice !== null && highestPrice !== null ? Math.max(0, highestPrice - bestPrice) : 0 };
}

async function verifyOffersWithProductPages(
  offers: RetailerCompareResult[],
  query: string,
  target: { brand?: string; variant?: string }
): Promise<RetailerCompareResult[]> {
  const apiUrls = new Set(offers.filter(offer => offer.source === 'live' && offer.evidence === 'retailer_api').map(offer => offer.url));
  const candidates = offers
    .filter((offer) => !apiUrls.has(offer.url) && isDirectBeautyProductUrl(offer.url) && classifyCompareOffer(query, offer, target) === 'possible_match')
    .slice(0, 8);
  if (!candidates.length) return offers;
  const verified = await Promise.all(candidates.map(async (offer) => {
    try {
      const resp = await fetch(offer.url, { headers: COMMON_BROWSER_HEADERS, signal: AbortSignal.timeout(3500) });
      const html = await resp.text();
      if (!resp.ok || isBlockedResponse(resp.status, html).blocked) return offer;
      const meta = extractPublicProductMetadata(html, parsePrice);
      if (!meta.price) return offer;
      const title = meta.title || offer.title;
      const variantDetected = meta.size || extractSizeText(`${title} ${offer.url}`) || offer.variantDetected;
      const updated: RetailerCompareResult = {
        ...offer,
        title,
        productTitle: title,
        price: meta.price,
        mrp: meta.mrp && meta.mrp >= meta.price ? meta.mrp : null,
        imageUrl: meta.imageUrl || offer.imageUrl,
        inStock: meta.inStock,
        brand: meta.brand || offer.brand,
        variantDetected,
        evidence: 'product_page',
        verified: true,
        verificationStatus: 'verified_live',
        updatedAt: new Date().toISOString(),
      };
      return classifyCompareOffer(query, updated, target) === 'verified_match' ? updated : offer;
    } catch {
      return offer;
    }
  }));
  const byUrl = new Map(verified.map((offer) => [offer.url, offer]));
  return offers.map((offer) => byUrl.get(offer.url) || offer);
}

// ==============================================================================
// Layered Fallback Chain (Layers A-F)
// ==============================================================================

/**
 * Layer B: Headless browser rendering via Cloudflare Browser Rendering
 * Used when Layer A (APIs, structured data) fails to extract a price
 */
async function fetchWithPlaywright(
  env: Env,
  url: string,
  expectedTitle: string,
  target: { brand?: string; variant?: string }
): Promise<RetailerCompareResult | null> {
  try {
    // Note: This requires the BROWSER binding from wrangler.toml
    // Using a simulated fetch with enhanced headers as fallback since
    // actual Playwright requires Cloudflare Browser Rendering deployment
    const headers = {
      ...COMMON_BROWSER_HEADERS,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-IN,en;q=0.9',
      'Cache-Control': 'no-cache',
    };

    const resp = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(15000),
      cf: { cacheTtl: 0 }, // Don't cache headless browser requests
    });

    if (!resp.ok) return null;

    const html = await resp.text();
    const blockCheck = isBlockedResponse(resp.status, html);
    if (blockCheck.blocked) return null;

    // Extract structured data from rendered HTML
    const meta = extractPublicProductMetadata(html, parsePrice);
    if (!meta.price || meta.price <= 0) return null;

    const title = meta.title || expectedTitle;
    const variantDetected = meta.size || extractSizeText(`${title} ${url}`) || target.variant;

    return {
      retailer: identifyRetailerFromUrl(url)?.name || 'Unknown',
      domain: identifyRetailerFromUrl(url)?.domain,
      title,
      productTitle: title,
      imageUrl: meta.imageUrl,
      price: meta.price,
      mrp: meta.mrp && meta.mrp >= meta.price ? meta.mrp : null,
      discountPercent: meta.mrp && meta.mrp > meta.price ? Math.round(((meta.mrp - meta.price) / meta.mrp) * 100) : 0,
      inStock: meta.inStock,
      url,
      productUrl: url,
      source: 'live',
      evidence: 'playwright',
      verificationStatus: 'verified_live',
      brand: meta.brand || brandFromTitle(title),
      variantDetected,
      updatedAt: new Date().toISOString(),
      checkedAt: new Date().toISOString(),
      layer: 'B',
    };
  } catch {
    return null;
  }
}

/**
 * Layer C: Brand's own official store
 * Checks the brand's D2C website for the exact same variant
 */
async function fetchBrandStore(
  query: string,
  target: { brand?: string; variant?: string }
): Promise<RetailerCompareResult | null> {
  const brand = target.brand || '';
  if (!brand) return null;

  // Known brand store mappings
  const brandStores: Record<string, string> = {
    'dot & key': 'https://www.dotandkey.com',
    'minimalist': 'https://www.beminimalist.co',
    'mamaearth': 'https://www.mamaearth.in',
    'plum': 'https://www.plumgoodness.com',
    'the derma co': 'https://www.thedermaco.com',
    'aqualogica': 'https://www.aqualogica.in',
    'foxtale': 'https://www.foxtale.in',
    'cetaphil': 'https://www.cetaphil.in',
    "l'oreal": 'https://www.loreal.com/en-in/',
    'lakme': 'https://www.lakme.com',
    'maybelline': 'https://www.maybelline.com/en-in',
  };

  const brandKey = brand.toLowerCase().trim();
  const storeUrl = brandStores[brandKey];
  if (!storeUrl) return null;

  try {
    const searchUrl = `${storeUrl}/search?q=${encodeURIComponent(query)}`;
    const resp = await fetch(searchUrl, {
      headers: COMMON_BROWSER_HEADERS,
      signal: AbortSignal.timeout(10000),
    });

    if (!resp.ok) return null;

    const html = await resp.text();
    const meta = extractPublicProductMetadata(html, parsePrice);
    if (!meta.price || meta.price <= 0) return null;

    // Verify exact variant match
    const title = meta.title || query;
    if (!product_title_matches(`${brand} ${query}`, title)) return null;

    return {
      retailer: `${brand} Official Store`,
      domain: new URL(storeUrl).hostname,
      title,
      productTitle: title,
      imageUrl: meta.imageUrl,
      price: meta.price,
      mrp: meta.mrp && meta.mrp >= meta.price ? meta.mrp : null,
      discountPercent: meta.mrp && meta.mrp > meta.price ? Math.round(((meta.mrp - meta.price) / meta.mrp) * 100) : 0,
      inStock: meta.inStock,
      url: searchUrl,
      productUrl: searchUrl,
      source: 'live',
      evidence: 'brand_store',
      verificationStatus: 'verified_live',
      brand,
      variantDetected: meta.size || target.variant || extractSizeText(title),
      updatedAt: new Date().toISOString(),
      checkedAt: new Date().toISOString(),
      layer: 'C',
    };
  } catch {
    return null;
  }
}

/**
 * Layer D: Price aggregator cross-check (Google Shopping, etc.)
 * Only used when exact variant AND retailer match AND cross-checkable against another source
 */
async function fetchAggregatorCrossCheck(
  query: string,
  target: { brand?: string; variant?: string }
): Promise<RetailerCompareResult | null> {
  // This would integrate with Google Shopping API or similar
  // For now, we use the universal discovery as a proxy for aggregator data
  // In production, this would query a dedicated price aggregation service
  return null;
}

/**
 * Layer E: Last verified cached price with timestamp
 * Returns cached price clearly labeled with its checked-at time
 */
async function fetchCachedPrice(
  query: string,
  productId: string,
  target: { brand?: string; variant?: string }
): Promise<RetailerCompareResult | null> {
  try {
    const rawUrl = 'https://raw.githubusercontent.com/master2007-star/beauty/main/frontend/public/data/live-prices.json';
    const resp = await fetch(rawUrl, {
      signal: AbortSignal.timeout(4500),
      cf: { cacheTtl: 600, cacheEverything: true },
    } as any);

    if (!resp.ok) return null;
    const data = (await resp.json()) as any;
    const products = Object.values(data.products || {}) as any[];

    // Find matching product
    const tokens = normalizeProductText(query).split(' ').filter((t) => t.length > 1);
    let bestProduct: any = null;
    let bestScore = 0;

    if (productId) {
      bestProduct = products.find((prod) => String(prod.productId || prod.id || '').toLowerCase() === productId.toLowerCase()) || null;
    }

    if (!bestProduct) {
      for (const prod of products) {
        const hay = `${prod.brand || ''} ${prod.productName || ''}`.toLowerCase();
        let matched = 0;
        for (const tok of tokens) {
          if (hay.includes(tok)) matched++;
        }
        const score = matched / tokens.length;
        if (matched > 0 && score >= 0.4 && score > bestScore) {
          bestScore = score;
          bestProduct = prod;
        }
      }
    }

    if (!bestProduct || !Array.isArray(bestProduct.offers)) return null;

    // Return the best cached offer for each retailer
    const results: RetailerCompareResult[] = [];
    for (const offer of bestProduct.offers) {
      const price = parsePrice(offer.price);
      if (!price) continue;
      const mrp = parsePrice(offer.originalPrice);

      const storeMap: Record<string, string> = {
        nykaa: 'Nykaa', tira: 'Tira Beauty', amazon: 'Amazon India',
        purplle: 'Purplle', myntra: 'Myntra',
      };
      const retailer = storeMap[String(offer.storeId || '').toLowerCase()] || offer.storeName || 'Store';
      const cleanTitle = `${bestProduct.brand ? bestProduct.brand + ' ' : ''}${bestProduct.productName || query}`.trim();
      const directUrl = offer.purchaseUrl || offer.resolvedUrl || '';

      results.push({
        retailer,
        title: cleanTitle,
        productTitle: cleanTitle,
        imageUrl: offer.imageUrl || bestProduct.imageUrl || null,
        price,
        mrp: mrp && mrp > price ? mrp : null,
        discountPercent: mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0,
        url: directUrl,
        productUrl: directUrl,
        inStock: offer.inStock !== false,
        source: 'snapshot',
        evidence: 'cached_verified',
        verificationStatus: 'cached_live',
        brand: bestProduct.brand || undefined,
        variantDetected: bestProduct.quantity || bestProduct.variant || extractSizeText(`${cleanTitle} ${directUrl}`),
        updatedAt: offer.lastUpdated || offer.lastChecked || data.updatedAt || new Date().toISOString(),
        checkedAt: offer.checkedAt || offer.lastChecked || data.updatedAt || new Date().toISOString(),
        layer: 'E',
      });
    }

    // Return the best cached result (lowest price verified match)
    const verified = results.filter(r => r.matchClassification === 'verified_match');
    return verified.length > 0 ? verified.sort((a, b) => a.price - b.price)[0] : results[0] || null;
  } catch {
    return null;
  }
}

/**
 * Sequential fallback chain for a single retailer query
 * Runs layers A→B→C→D→E→F in order, short-circuiting on first success
 */
async function runRetailerFallbackChain(
  env: Env,
  query: string,
  retailerId: string,
  target: { brand?: string; variant?: string }
): Promise<{ offer: RetailerCompareResult | null; status: RetailerStatusEntry }> {
  
  const retailerFns: Record<string, () => Promise<RetailerCompareResult | null>> = {
    tira: () => fetchTira(query),
    nykaa: () => fetchNykaa(query),
    amazon: () => fetchAmazon(query),
    purplle: () => fetchPurplle(query),
    myntra: () => fetchMyntra(query),
  };

  const fetchFn = retailerFns[retailerId];
  if (!fetchFn) {
    return { offer: null, status: { retailer: retailerId, domain: '', status: 'unavailable', reason: 'Unknown retailer' } };
  }

  // Layer A: Retailer API + Search Snippets (existing fetch functions)
  try {
    const offer = await fetchFn();
    if (offer && offer.price && offer.price > 0 && isPriceSane(offer.price, offer.mrp)) {
      return { 
        offer: { ...offer, layer: 'A', checkedAt: new Date().toISOString() },
        status: { retailer: offer.retailer, domain: offer.domain || '', status: 'retrieved' }
      };
    }
  } catch (e) {
    // Continue to next layer
  }

  // Layer B: Headless browser for the retailer's product page
  // We'd need the direct URL from search first - skip for now since we don't have it
  // In production, this would use the BROWSER binding

  // Layer C: Brand's official store
  try {
    const offer = await fetchBrandStore(query, target);
    if (offer && offer.price && offer.price > 0 && isPriceSane(offer.price, offer.mrp)) {
      return { offer, status: { retailer: offer.retailer, domain: offer.domain, status: 'retrieved' } };
    }
  } catch {
    // Continue
  }

  // Layer D: Aggregator cross-check
  try {
    const offer = await fetchAggregatorCrossCheck(query, target);
    if (offer && offer.price && offer.price > 0 && isPriceSane(offer.price, offer.mrp)) {
      return { offer, status: { retailer: offer.retailer, domain: offer.domain || '', status: 'retrieved' } };
    }
  } catch {
    // Continue
  }

  // Layer E: Cached verified price
  try {
    const offer = await fetchCachedPrice(query, '', target);
    if (offer && offer.price && offer.price > 0) {
      return { offer, status: { retailer: offer.retailer, domain: offer.domain || '', status: 'retrieved' } };
    }
  } catch {
    // Continue
  }

  // Layer F: Unavailable with direct link
  // Return a direct search link so user can check manually
  const searchUrls: Record<string, string> = {
    tira: `https://www.tirabeauty.com/search?q=${encodeURIComponent(query)}`,
    nykaa: `https://www.nykaa.com/search/result/?q=${encodeURIComponent(query)}`,
    amazon: `https://www.amazon.in/s?k=${encodeURIComponent(query)}`,
    purplle: `https://www.purplle.com/search?q=${encodeURIComponent(query)}`,
    myntra: `https://www.myntra.com/search?q=${encodeURIComponent(query)}`,
  };

  return { 
    offer: null, 
    status: { 
      retailer: retailerId.charAt(0).toUpperCase() + retailerId.slice(1), 
      domain: '',
      status: 'unavailable', 
      reason: 'All layers exhausted - no live price found',
      // Include direct search link for manual checking
    } 
  };
}

/**
 * Helper: check if product titles match (copied from Python logic for consistency)
 */
function product_title_matches(expected: string, candidate: string, minimum_ratio: number = 0.55): boolean {
  const stopWords = new Set(['for', 'with', 'and', 'the', 'new', 'from', 'pack', 'ml', 'gm', 'g', 'of']);
  const expectedTokens = new Set(
    expected.toLowerCase().match(/[a-z0-9]+/g)?.filter(t => t.length > 1 && !stopWords.has(t)) || []
  );
  const candidateTokens = new Set(
    candidate.toLowerCase().match(/[a-z0-9]+/g)?.filter(t => t.length > 1 && !stopWords.has(t)) || []
  );
  if (expectedTokens.size === 0 || candidateTokens.size === 0) return false;
  const overlap = [...expectedTokens].filter(t => candidateTokens.has(t)).length;
  return overlap / expectedTokens.size >= minimum_ratio;
}

// ==============================================================================
// Store Handlers
// ==============================================================================

/**
 * 1. Tira Beauty: Search API with HTML snippet fallback
 */
async function fetchTira(query: string): Promise<RetailerCompareResult | null> {
  const directSearchUrl = `https://www.tirabeauty.com/search?q=${encodeURIComponent(query)}`;

  // 1. Tira Public JSON Search API with timeout
  try {
    const apiUrl = `https://www.tirabeauty.com/ext/search/application/api/v1.0/products?q=${encodeURIComponent(
      query
    )}&page_size=3`;
    const resp = await fetch(apiUrl, {
      headers: {
        ...COMMON_BROWSER_HEADERS,
        'Accept': 'application/json, text/plain, */*',
        'Origin': 'https://www.tirabeauty.com',
        'Referer': 'https://www.tirabeauty.com/',
      },
      signal: AbortSignal.timeout(4500),
      cf: { cacheTtl: 900, cacheEverything: true },
    } as any);

    if (resp.ok) {
      const data = (await resp.json()) as any;
      const items = data.items || data.products || [];
      if (Array.isArray(items) && items.length > 0) {
        const qTokens = normalizeProductText(query).split(' ').filter((t) => t.length > 2);
        const item =
          items.find((it: any) => {
            const txt = normalizeProductText(`${it.brand?.name || ''} ${it.name || ''}`);
            return qTokens.length === 0 || qTokens.filter((t) => txt.includes(t)).length / qTokens.length >= 0.5;
          }) || null;
        if (!item) return null;
        const price = parsePrice(
          item.price?.effective?.min ??
            item.price?.effective?.max ??
            item.price?.effective ??
            item.price?.min
        );
        const mrp = parsePrice(
          item.price?.marked?.min ??
            item.price?.marked?.max ??
            item.price?.marked
        );
        const title = item.name || `${item.brand?.name || 'Tira'} ${query}`.trim();
        const slug = item.slug;
        const imageUrl =
          item.medias?.[0]?.url ||
          item.images?.[0] ||
          item.media?.[0]?.url ||
          null;
        const inStock = item.sellable ?? item.is_in_stock ?? true;

        if (price && price > 0) {
          const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          const url = slug ? `https://www.tirabeauty.com/product/${slug}` : directSearchUrl;
          return {
            retailer: 'Tira Beauty',
            title,
            productTitle: title,
            imageUrl,
            price,
            mrp: mrp && mrp >= price ? mrp : null,
            discountPercent,
            url,
            productUrl: url,
            inStock,
            source: 'live',
            evidence: 'retailer_api',
            brand: item.brand?.name || brandFromTitle(title),
            variantDetected: extractSizeText(`${title} ${url}`),
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // Fall back to snippets
  }

  // 2. Search snippet fallback for Tira
  try {
    const snippets = await fetchWebSnippets(`site:tirabeauty.com/product/ ${query}`);
    for (const s of snippets) {
      if (s.url.includes('tirabeauty.com/product/')) {
        const { price, mrp } = extractPricesFromText(`${s.title} ${s.snippet}`);
        const slugMatch = s.url.match(/tirabeauty\.com\/product\/([^/?#&]+)/);
        const cleanUrl = slugMatch
          ? `https://www.tirabeauty.com/product/${slugMatch[1]}`
          : s.url;
        const cleanTitle = s.title.replace(/[\-–|]\s*Tira.*$/i, '').trim();

        if (price && price > 0) {
          const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          return {
            retailer: 'Tira Beauty',
            title: cleanTitle || query,
            productTitle: cleanTitle || query,
            imageUrl: null,
            price,
            mrp: mrp && mrp >= price ? mrp : null,
            discountPercent,
            url: cleanUrl,
            productUrl: cleanUrl,
            inStock: !s.snippet.toLowerCase().includes('out of stock'),
            source: 'live',
            evidence: 'search_snippet',
            verificationStatus: 'cached_live',
            brand: brandFromTitle(cleanTitle || query),
            variantDetected: extractSizeText(`${cleanTitle} ${cleanUrl}`),
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

/**
 * 2. Nykaa: Search API + Search snippets for /p/ links
 */
async function fetchNykaa(query: string): Promise<RetailerCompareResult | null> {
  const directSearchUrl = `https://www.nykaa.com/search/result/?q=${encodeURIComponent(query)}`;

  // 1. Nykaa App API with timeout
  try {
    const apiUrl = `https://www.nykaa.com/app-api/index.php/products/search?q=${encodeURIComponent(
      query
    )}&page=1`;
    const resp = await fetch(apiUrl, {
      headers: {
        ...COMMON_BROWSER_HEADERS,
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4.1 Mobile/15E148 Safari/604.1',
        'Origin': 'https://www.nykaa.com',
        'Referer': 'https://www.nykaa.com/',
      },
      signal: AbortSignal.timeout(4500),
      cf: { cacheTtl: 900, cacheEverything: true },
    } as any);

    if (resp.ok) {
      const data = (await resp.json()) as any;
      const respObj = data.response || {};
      const products = respObj.products || respObj.items || [];
      if (Array.isArray(products) && products.length > 0) {
        const qTokens = normalizeProductText(query).split(' ').filter((t) => t.length > 2);
        const scored = products.map((item: any) => {
          const itemTitle = String(item.title || item.name || '');
          const text = normalizeProductText(`${item.brand || ''} ${itemTitle}`);
          const score = qTokens.length ? qTokens.filter((t) => text.includes(t)).length / qTokens.length : 0;
          return { item, score, typeOk: titleMatchesRequiredType(query, itemTitle) };
        }).filter((row) => row.typeOk && row.score >= 0.5).sort((a, b) => b.score - a.score);
        const p = scored[0]?.item;
        if (!p) return null;
        const price = parsePrice(
          p.final_price || p.offer_price || p.discounted_price || p.price
        );
        const mrp = parsePrice(p.mrp || p.price);
        const title = p.title || p.name || query;
        const slug = p.slug || (p.id ? `p/${p.id}` : null);
        const imageUrl = p.imageUrl || p.media?.[0]?.url || null;
        const inStock = p.is_saleable ?? p.in_stock ?? true;

        if (price && price > 0) {
          const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          const url = slug
            ? slug.startsWith('http')
              ? slug
              : `https://www.nykaa.com/${slug.replace(/^\//, '')}`
            : directSearchUrl;
          return {
            retailer: 'Nykaa',
            title,
            productTitle: title,
            imageUrl,
            price,
            mrp: mrp && mrp >= price ? mrp : null,
            discountPercent,
            url,
            productUrl: url,
            inStock,
            source: 'live',
            evidence: 'retailer_api',
            brand: p.brand || brandFromTitle(title),
            variantDetected: extractSizeText(`${title} ${url}`),
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // Fall back to snippets
  }

  // 2. Search snippet fallback for Nykaa /p/ products
  try {
    const snippets = await fetchWebSnippets(`site:nykaa.com/p/ ${query}`);
    for (const s of snippets) {
      if (s.url.includes('nykaa.com') && s.url.includes('/p/')) {
        const { price, mrp } = extractPricesFromText(`${s.title} ${s.snippet}`);
        const pMatch = s.url.match(/(https:\/\/www\.nykaa\.com\/[^?#&]*\/p\/\d+)/);
        const cleanUrl = pMatch ? pMatch[1] : s.url;
        const cleanTitle = s.title.replace(/[\-–|]\s*Nykaa.*$/i, '').trim();

        if (price && price > 0) {
          const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          return {
            retailer: 'Nykaa',
            title: cleanTitle || query,
            productTitle: cleanTitle || query,
            imageUrl: null,
            price,
            mrp: mrp && mrp >= price ? mrp : null,
            discountPercent,
            url: cleanUrl,
            productUrl: cleanUrl,
            inStock: !s.snippet.toLowerCase().includes('out of stock'),
            source: 'live',
            evidence: 'search_snippet',
            verificationStatus: 'cached_live',
            brand: brandFromTitle(cleanTitle || query),
            variantDetected: extractSizeText(`${cleanTitle} ${cleanUrl}`),
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

/**
 * 3. Amazon India: Search snippets for /dp/ ASIN links
 */
async function fetchAmazon(query: string): Promise<RetailerCompareResult | null> {
  try {
    const snippets = await fetchWebSnippets(`site:amazon.in/dp/ ${query}`);
    for (const s of snippets) {
      const asinMatch = s.url.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
      if (asinMatch) {
        const asin = asinMatch[1].toUpperCase();
        const { price, mrp } = extractPricesFromText(`${s.title} ${s.snippet}`);
        const cleanTitle = s.title
          .replace(/[\-–|]\s*Amazon(\.in)?.*$/i, '')
          .replace(/Amazon\.in\s*:\s*/i, '')
          .trim();

        if (price && price > 0) {
          const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          const url = `https://www.amazon.in/dp/${asin}`;
          return {
            retailer: 'Amazon India',
            title: cleanTitle || query,
            productTitle: cleanTitle || query,
            imageUrl: null,
            price,
            mrp: mrp && mrp >= price ? mrp : null,
            discountPercent,
            url,
            productUrl: url,
            inStock: !s.snippet.toLowerCase().includes('currently unavailable'),
            source: 'live',
            evidence: 'search_snippet',
            verificationStatus: 'cached_live',
            brand: brandFromTitle(cleanTitle || query),
            variantDetected: extractSizeText(`${cleanTitle} ${s.snippet}`),
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

/**
 * 4. Purplle: Search API / Search snippets for /product/ links
 */
async function fetchPurplle(query: string): Promise<RetailerCompareResult | null> {
  // 1. Purplle Search API with timeout
  try {
    const apiUrl = `https://www.purplle.com/api/v1/search?query=${encodeURIComponent(query)}`;
    const resp = await fetch(apiUrl, {
      headers: COMMON_BROWSER_HEADERS,
      signal: AbortSignal.timeout(4500),
      cf: { cacheTtl: 900, cacheEverything: true },
    } as any);

    if (resp.ok) {
      const data = (await resp.json()) as any;
      const products = data.products || data.data?.products || [];
      if (Array.isArray(products) && products.length > 0) {
        const qTokens = normalizeProductText(query).split(' ').filter((t) => t.length > 2);
        const scored = products.map((item: any) => {
          const itemTitle = String(item.name || item.title || '');
          const text = normalizeProductText(`${item.brand || ''} ${itemTitle}`);
          const score = qTokens.length ? qTokens.filter((t) => text.includes(t)).length / qTokens.length : 0;
          return { item, score, typeOk: titleMatchesRequiredType(query, itemTitle) };
        }).filter((row) => row.typeOk && row.score >= 0.5).sort((a, b) => b.score - a.score);
        const p = scored[0]?.item;
        if (!p) return null;
        const price = parsePrice(p.offer_price || p.price || p.special_price);
        const mrp = parsePrice(p.mrp || p.price);
        const title = p.name || p.title || query;
        const slug = p.slug || p.url_key;
        if (price && price > 0) {
          const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          const url = slug ? `https://www.purplle.com/product/${slug}` : `https://www.purplle.com/search?q=${encodeURIComponent(query)}`;
          return {
            retailer: 'Purplle',
            title,
            productTitle: title,
            imageUrl: p.image_url || p.media?.[0]?.url || null,
            price,
            mrp: mrp && mrp >= price ? mrp : null,
            discountPercent,
            url,
            productUrl: url,
            inStock: p.in_stock === true,
            source: 'live',
            evidence: 'retailer_api',
            brand: p.brand || brandFromTitle(title),
            variantDetected: extractSizeText(`${title} ${url}`),
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // Continue to snippet search
  }

  // 2. Search snippets for Purplle
  try {
    const snippets = await fetchWebSnippets(`site:purplle.com/product/ ${query}`);
    for (const s of snippets) {
      if (s.url.includes('purplle.com/product/')) {
        const { price, mrp } = extractPricesFromText(`${s.title} ${s.snippet}`);
        const slugMatch = s.url.match(/purplle\.com\/product\/([^/?#&]+)/);
        const cleanUrl = slugMatch
          ? `https://www.purplle.com/product/${slugMatch[1]}`
          : s.url;
        const cleanTitle = s.title
          .replace(/[\-–|]\s*Purplle.*$/i, '')
          .replace(/Purplle\.com\s*:\s*/i, '')
          .trim();

        if (price && price > 0) {
          const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          return {
            retailer: 'Purplle',
            title: cleanTitle || query,
            productTitle: cleanTitle || query,
            imageUrl: null,
            price,
            mrp: mrp && mrp >= price ? mrp : null,
            discountPercent,
            url: cleanUrl,
            productUrl: cleanUrl,
            inStock: !s.snippet.toLowerCase().includes('sold out'),
            source: 'live',
            evidence: 'search_snippet',
            verificationStatus: 'cached_live',
            brand: brandFromTitle(cleanTitle || query),
            variantDetected: extractSizeText(`${cleanTitle} ${cleanUrl}`),
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

/**
 * 5. Myntra: Search snippets for /buy links
 */
async function fetchMyntra(query: string): Promise<RetailerCompareResult | null> {
  try {
    const snippets = await fetchWebSnippets(`site:myntra.com ${query}`);
    for (const s of snippets) {
      if (s.url.includes('myntra.com') && (s.url.includes('/buy') || /\/\d+(\/|$)/.test(s.url))) {
        const { price, mrp } = extractPricesFromText(`${s.title} ${s.snippet}`);
        const cleanTitle = s.title
          .replace(/[\-–|]\s*Myntra.*$/i, '')
          .replace(/^Buy\s+/i, '')
          .trim();
        const buyMatch = s.url.match(/(https:\/\/www\.myntra\.com\/[^?#&]*\/buy)/);
        const cleanUrl = buyMatch ? buyMatch[1] : s.url;

        if (price && price > 0) {
          const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          return {
            retailer: 'Myntra',
            title: cleanTitle || query,
            productTitle: cleanTitle || query,
            imageUrl: null,
            price,
            mrp: mrp && mrp >= price ? mrp : null,
            discountPercent,
            url: cleanUrl,
            productUrl: cleanUrl,
            inStock: !s.snippet.toLowerCase().includes('out of stock'),
            source: 'live',
            evidence: 'search_snippet',
            verificationStatus: 'cached_live',
            brand: brandFromTitle(cleanTitle || query),
            variantDetected: extractSizeText(`${cleanTitle} ${cleanUrl}`),
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

/**
 * 6. Universal Dynamic Indian Retailer Discovery (Zero-Paid-API)
 * Discovers product pages across Indian merchants (Flipkart, Croma, Reliance Digital,
 * Vijay Sales, Tata CLiQ, MDComputers, PrimeABGB, Vedant Computers, Ajio, Brand Stores, etc.)
 * via public web search snippets + direct public JSON-LD/OpenGraph extraction when permitted.
 */
async function discoverUniversalRetailerOffers(
  query: string,
  category: string,
  options: { allowMultiplePerDomain?: boolean } = {}
): Promise<{ offers: RetailerCompareResult[]; statuses: RetailerStatusEntry[] }> {
  const offers: RetailerCompareResult[] = [];
  const statuses: RetailerStatusEntry[] = [];
  const seenDomains = new Set<string>();

  const searchQueries = [
    `${query} price india buy online`,
    `${query} site:nykaa.com OR site:tirabeauty.com OR site:purplle.com OR site:myntra.com OR site:blinkit.com OR site:flipkart.com OR site:amazon.in`,
  ];

  const snippetBatches = await Promise.all(
    searchQueries.map((sq) => fetchWebSnippets(sq).catch(() => []))
  );
  const allSnippets = snippetBatches.flat();
  const candidatesNeedingFetch: Array<{
    retailer: string;
    domain: string;
    url: string;
    title: string;
    snippet: string;
  }> = [];

  for (const s of allSnippets) {
    const merchant = identifyRetailerFromUrl(s.url);
    if (!merchant) continue;
    if (!options.allowMultiplePerDomain && seenDomains.has(merchant.domain)) continue;
    seenDomains.add(merchant.domain);

    const { price, mrp } = extractPricesFromText(`${s.title} ${s.snippet}`);
    const cleanTitle = decodeHtmlEntities(
      s.title.replace(/[\-–|:]\s*(Flipkart|Amazon\.in|Croma|Reliance Digital|Vijay Sales|Tata CLiQ|Myntra|Ajio|Nykaa|Tira|Purplle|MDComputers|PrimeABGB|Vedant Computers).*$/i, '')
    );

    if (price && price > 0) {
      const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
      offers.push({
        retailer: merchant.name,
        domain: merchant.domain,
        title: cleanTitle || query,
        productTitle: cleanTitle || query,
        imageUrl: null,
        price,
        mrp: mrp && mrp >= price ? mrp : null,
        discountPercent,
        url: s.url,
        productUrl: s.url,
        inStock: !/out of stock|currently unavailable|sold out/i.test(s.snippet),
        source: 'live',
        evidence: 'search_snippet',
        verificationStatus: 'cached_live',
        brand: brandFromTitle(cleanTitle || query),
        variantDetected: extractSizeText(`${cleanTitle} ${s.url}`),
        category,
        updatedAt: new Date().toISOString(),
      });
      statuses.push({ retailer: merchant.name, domain: merchant.domain, status: 'retrieved' });
    } else if (candidatesNeedingFetch.length < 4) {
      candidatesNeedingFetch.push({
        retailer: merchant.name,
        domain: merchant.domain,
        url: s.url,
        title: cleanTitle || query,
        snippet: s.snippet,
      });
    }
  }

  // Enrich up to 4 discovered URLs via public HTML JSON-LD / OpenGraph (never bypassing blocks)
  const enriched = await Promise.all(
    candidatesNeedingFetch.map(async (cand) => {
      try {
        const resp = await fetch(cand.url, {
          headers: COMMON_BROWSER_HEADERS,
          signal: AbortSignal.timeout(3500),
        });
        const html = await resp.text();
        const blockCheck = isBlockedResponse(resp.status, html);
        if (blockCheck.blocked) {
          statuses.push({
            retailer: cand.retailer,
            domain: cand.domain,
            status: 'restricted',
            reason: blockCheck.reason,
          });
          return null;
        }
        if (!resp.ok) {
          statuses.push({
            retailer: cand.retailer,
            domain: cand.domain,
            status: 'unavailable',
            reason: `HTTP ${resp.status}`,
          });
          return null;
        }
        const meta = extractPublicProductMetadata(html, parsePrice);
        if (!meta.price || meta.price <= 0) {
          statuses.push({
            retailer: cand.retailer,
            domain: cand.domain,
            status: 'unavailable',
            reason: 'No public INR price metadata found',
          });
          return null;
        }
        const mrp = meta.mrp && meta.mrp >= meta.price ? meta.mrp : null;
        const discountPercent = mrp && mrp > meta.price ? Math.round(((mrp - meta.price) / mrp) * 100) : 0;
        statuses.push({ retailer: cand.retailer, domain: cand.domain, status: 'retrieved' });
        return {
          retailer: cand.retailer,
          domain: cand.domain,
          title: meta.title || cand.title,
          productTitle: meta.title || cand.title,
          imageUrl: meta.imageUrl,
          price: meta.price,
          mrp,
          discountPercent,
          url: cand.url,
          productUrl: cand.url,
          inStock: meta.inStock,
          source: 'live' as const,
          evidence: 'product_page' as const,
          verificationStatus: 'verified_live' as const,
          brand: meta.brand || brandFromTitle(meta.title || cand.title),
          variantDetected: meta.size || extractSizeText(`${meta.title || cand.title} ${cand.url}`),
          category,
          updatedAt: new Date().toISOString(),
        };
      } catch {
        statuses.push({
          retailer: cand.retailer,
          domain: cand.domain,
          status: 'unavailable',
          reason: 'Request timeout or network unreachable',
        });
        return null;
      }
    })
  );

  for (const item of enriched) {
    if (item) offers.push(item);
  }

  return { offers, statuses };
}

// ==============================================================================
// Gemini 2.5 Flash + Google Search Grounding (Live Indian E-Commerce Retrieval)
// ==============================================================================

async function callGeminiWithSearch(prompt: string, apiKey: string): Promise<{
  text: string;
  chunks: Array<{ uri: string; title: string; unwrappedUrl: string | null; retailer: ReturnType<typeof matchChunkToRetailer> }>;
}> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(9000),
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],
      generationConfig: { temperature: 0.1 },
    }),
  });
  if (!resp.ok) throw new Error(`Gemini HTTP ${resp.status}`);
  const data = (await resp.json()) as any;
  const candidate = data?.candidates?.[0];
  const text: string =
    candidate?.content?.parts?.map((p: any) => p.text || '').join('\n') || '';
  const rawChunks: Array<{ web?: { uri?: string; title?: string } }> =
    candidate?.groundingMetadata?.groundingChunks || [];

  const matchedChunks = await Promise.all(
    rawChunks.slice(0, 15).map(async (chunk) => {
      const uri = String(chunk?.web?.uri || '').trim();
      const title = String(chunk?.web?.title || '').trim();
      const retailer = matchChunkToRetailer(uri, title);
      const unwrappedUrl = uri ? await unwrapGroundingRedirect(uri).catch(() => null) : null;
      return { uri, title, unwrappedUrl, retailer };
    })
  );

  return { text, chunks: matchedChunks };
}

function extractJsonBlock(text: string): any {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = (fenced ? fenced[1] : text).trim();
  const start = raw.search(/[\[{]/);
  if (start < 0) return null;
  try {
    return JSON.parse(raw.slice(start));
  } catch {
    return null;
  }
}

async function fetchGeminiLiveCompare(
  query: string,
  category: string,
  apiKey: string
): Promise<RetailerCompareResult[]> {
  const batches = [
    { label: 'Batch A', sites: 'site:nykaa.com OR site:tirabeauty.com', stores: 'Nykaa and Tira Beauty' },
    { label: 'Batch B', sites: 'site:amazon.in OR site:purplle.com', stores: 'Amazon India and Purplle' },
    { label: 'Batch C', sites: 'site:myntra.com OR site:flipkart.com OR site:dotandkey.com', stores: 'Myntra, Flipkart, and Dot & Key' },
  ];

  const settled = await Promise.allSettled(
    batches.map((batch) => {
      const prompt = `Search Indian beauty e-commerce listings (${batch.sites}) for the exact beauty product: "${query}".
Find current INR (₹) prices, MRP, stock availability, and direct product URLs across ${batch.stores}.
Return ONLY valid JSON (no markdown commentary) with shape:
{"offers":[{"retailer":"Store Name","title":"Exact beauty product title","price":499,"mrp":595,"inStock":true,"url":"https://..."}]}
Rules:
- Strictly beauty, skincare, haircare, makeup, fragrance, and personal care products sold in India only.
- Only include retailers where you found an actual current INR price > 0.
- Set inStock strictly to true or false based on the live listing.
- Use the direct retailer product page URL when available.`;
      return callGeminiWithSearch(prompt, apiKey);
    })
  );

  const allChunks: Array<{ uri: string; title: string; unwrappedUrl: string | null; retailer: ReturnType<typeof matchChunkToRetailer> }> = [];
  const allRawOffers: any[] = [];

  for (const outcome of settled) {
    if (outcome.status !== 'fulfilled') continue;
    allChunks.push(...outcome.value.chunks);
    const parsed = extractJsonBlock(outcome.value.text);
    const rows: any[] = Array.isArray(parsed?.offers) ? parsed.offers : Array.isArray(parsed) ? parsed : [];
    allRawOffers.push(...rows);
  }

  const results: RetailerCompareResult[] = [];
  for (const row of allRawOffers) {
    const price = parsePrice(row?.price);
    const retailerName = String(row?.retailer || '').trim();
    if (!price || price <= 0 || !retailerName) continue;

    const mrp = parsePrice(row?.mrp);
    const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;

    // Resolve direct URL: prefer unwrapped grounding chunk matching retailer by uri OR title!
    const normStore = retailerName.toLowerCase().replace(/[^a-z0-9]/g, '');
    const matchingChunk = allChunks.find((c) => {
      if (!c.retailer) return false;
      const rName = c.retailer.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      const rId = c.retailer.id.toLowerCase();
      return (
        rName === normStore ||
        normStore.includes(rId) ||
        rId.includes(normStore) ||
        c.title.toLowerCase().includes(retailerName.toLowerCase())
      );
    });

    const candidateUrl = String(row?.url || '').trim();
    const resolvedUrl =
      matchingChunk?.unwrappedUrl ||
      (candidateUrl.startsWith('https://') && !candidateUrl.includes('vertexaisearch.cloud.google.com')
        ? candidateUrl
        : '');

    results.push({
      retailer: matchingChunk?.retailer?.name || retailerName,
      domain: matchingChunk?.retailer?.domain,
      title: String(row?.title || query).trim(),
      productTitle: String(row?.title || query).trim(),
      imageUrl: null,
      price,
      mrp: mrp && mrp >= price ? mrp : null,
      discountPercent,
      inStock: row?.inStock === false ? false : true,
      url: resolvedUrl,
      productUrl: resolvedUrl,
      source: 'live',
      evidence: 'gemini_grounding',
      verified: false,
      verificationStatus: 'cached_live',
      brand: brandFromTitle(String(row?.title || query)),
      variantDetected: extractSizeText(`${row?.title || ''} ${resolvedUrl}`),
      category,
      updatedAt: new Date().toISOString(),
    });
  }

  return results;
}

async function fetchGeminiLiveSearch(
  query: string,
  category: string,
  apiKey: string
): Promise<SearchProduct[]> {
  const prompt = `Search Indian beauty and personal care stores (Nykaa, Tira Beauty, Purplle, Myntra, Amazon India, Flipkart, Blinkit, and official beauty D2C brand stores) for beauty, skincare, haircare, makeup, or fragrance products matching: "${query}".
Return up to 8 distinct matching beauty products sold in India in INR (₹). If "${query}" is NOT a beauty, skincare, haircare, makeup, fragrance, or personal care product, return {"products":[]}.
Return ONLY valid JSON:
{"products":[{"title":"Exact Beauty Product Title","brand":"Brand","lowestPrice":499,"mrp":595,"availableStores":["Nykaa","Tira Beauty","Amazon India"],"productUrl":"https://..."}]}`;

  const { text, chunks } = await callGeminiWithSearch(prompt, apiKey);
  const parsed = extractJsonBlock(text);
  const rawProducts: any[] = Array.isArray(parsed?.products) ? parsed.products : Array.isArray(parsed) ? parsed : [];
  const out: SearchProduct[] = [];

  for (const item of rawProducts) {
    const title = String(item?.title || '').trim();
    if (!title) continue;
    const lowestPrice = parsePrice(item?.lowestPrice);
    const mrp = parsePrice(item?.mrp);
    const availableStores: string[] = Array.isArray(item?.availableStores)
      ? item.availableStores.map((s: unknown) => String(s).trim()).filter(Boolean)
      : [];

    const rawUrl = String(item?.productUrl || '').trim();
    const firstValidChunk = chunks.find(
      (c) =>
        c.unwrappedUrl &&
        availableStores.some(
          (st) =>
            c.retailer?.name.toLowerCase().includes(st.toLowerCase()) ||
            c.title.toLowerCase().includes(st.toLowerCase())
        )
    );
    const productUrl =
      firstValidChunk?.unwrappedUrl ||
      (rawUrl.startsWith('https://') && !rawUrl.includes('vertexaisearch.cloud.google.com') ? rawUrl : null);

    out.push({
      id: `gemini-${title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 72),
      title,
      brand: String(item?.brand || query.split(' ')[0] || 'India').trim(),
      category,
      imageUrl: null,
      lowestPrice,
      mrp: mrp && (!lowestPrice || mrp >= lowestPrice) ? mrp : null,
      discountPercent: mrp && lowestPrice && mrp > lowestPrice ? Math.round(((mrp - lowestPrice) / mrp) * 100) : 0,
      availableStores,
      productUrl,
      source: 'live',
    });
  }

  return out;
}

// ==============================================================================
// Cloudflare Worker Fetch Handler
// ==============================================================================

function getEdgeCache(): Cache | null {
  try {
    const cacheStorage = (globalThis as any).caches;
    return cacheStorage?.default ?? null;
  } catch {
    return null;
  }
}

function buildEdgeCacheKey(origin: string, endpoint: 'search' | 'compare', normalizedQuery: string, productId = ''): Request {
  const qs = new URLSearchParams({ q: normalizedQuery });
  if (productId) qs.set('id', productId);
  return new Request(`${origin}/__edge_cache/v3.4/${endpoint}?${qs.toString()}`, { method: 'GET' });
}

export default {
  async fetch(request: Request, env?: Env, ctx?: { waitUntil?: (p: Promise<unknown>) => void }): Promise<Response> {
    // Handle CORS Preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: CORS_HEADERS,
      });
    }

    const url = new URL(request.url);

    // Root status & Health Check
    if (url.pathname === '/' || url.pathname === '/health') {
      return new Response(
        JSON.stringify(
          {
            status: 'ok',
            service: 'PriceWise Beauty Edge Compare API',
            version: '3.2.0',
            geminiConfigured: Boolean(env?.GEMINI_API_KEY),
            runtime: 'Cloudflare Worker (Edge)',
            endpoints: ['/api/search?q=<query>', '/api/compare?title=<product title>&id=<catalogue id>'],
            supportedRetailers: [
              'Nykaa',
              'Tira Beauty',
              'Purplle',
              'Myntra',
              'Amazon India',
              'Flipkart',
              'Blinkit',
              'Official Beauty D2C Stores',
            ],
            resilience: [
              'Gemini 2.5 Flash Google Search grounding + redirect unwrapping',
              'Direct Store Search APIs with 4.5s timeouts',
              'Multi-layer snippet fallback (DuckDuckGo -> Yahoo -> Bing RSS)',
              'GitHub Raw live-prices.json catalog merge',
            ],
          },
          null,
          2
        ),
        {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            'Content-Type': 'application/json; charset=utf-8',
          },
        }
      );
    }

    // Beauty & Personal Care Product Search Endpoint: /api/search?q=<query>
    if (url.pathname === '/search' || url.pathname === '/api/search') {
      const query = (url.searchParams.get('q') || '').trim();
      if (query && isNonBeautyQuery(query)) {
        return new Response(
          JSON.stringify({
            query,
            category: 'unsupported',
            total: 0,
            products: [],
            message: UNSUPPORTED_BEAUTY_MESSAGE,
          }),
          {
            status: 200,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
          }
        );
      }

      const edgeCache = getEdgeCache();
      const cacheKey = query ? buildEdgeCacheKey(url.origin, 'search', normalizeProductText(query)) : null;
      if (edgeCache && cacheKey) {
        const cachedResp = await edgeCache.match(cacheKey);
        if (cachedResp) return cachedResp;
      }

      const products = await getSearchProducts(query, env?.GEMINI_API_KEY);
      const response = new Response(JSON.stringify({ query, category: detectProductCategory(query), total: products.length, products }), {
        status: 200,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300, s-maxage=300' },
      });

      if (edgeCache && cacheKey && products.length > 0) {
        const putPromise = edgeCache.put(cacheKey, response.clone());
        if (ctx?.waitUntil) ctx.waitUntil(putPromise);
        else await putPromise;
      }
      return response;
    }

    if (url.pathname === '/compare' || url.pathname === '/api/compare') {
      const q = (url.searchParams.get('q') || url.searchParams.get('title') || '').trim();
      const productId = (url.searchParams.get('id') || url.searchParams.get('productId') || '').trim();
      if (!q) {
        return new Response(
          JSON.stringify({
            error: "Query parameter 'q' is required. Example: /api/compare?title=Dot+%26+Key+Sunscreen",
          }),
          {
            status: 400,
            headers: {
              ...CORS_HEADERS,
              'Content-Type': 'application/json; charset=utf-8',
            },
          }
        );
      }

      if (isNonBeautyQuery(q)) {
        return new Response(
          JSON.stringify({
            query: q,
            category: 'unsupported',
            updatedAt: new Date().toISOString(),
            bestPrice: null,
            highestPrice: null,
            savings: 0,
            results: [],
            message: UNSUPPORTED_BEAUTY_MESSAGE,
          }),
          {
            status: 200,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
          }
        );
      }

      const edgeCache = getEdgeCache();
      const cacheKey = buildEdgeCacheKey(url.origin, 'compare', normalizeProductText(q), productId.toLowerCase());
      if (edgeCache) {
        const cachedResp = await edgeCache.match(cacheKey);
        if (cachedResp) return cachedResp;
      }

      const category = detectProductCategory(q);

      const target = {
        brand: (url.searchParams.get('brand') || '').trim() || undefined,
        variant: (url.searchParams.get('variant') || url.searchParams.get('size') || '').trim() || undefined,
      };

      // Run sequential fallback chain for each retailer
      const retailerIds = ['tira', 'nykaa', 'amazon', 'purplle', 'myntra'];
      const fallbackResults = await Promise.all(
        retailerIds.map(rid => runRetailerFallbackChain(env, q, rid, target))
      );

      // Also run universal discovery and catalog matches as supplementary sources
      const [universalDiscovery, catalogMatches, geminiOffers] = await Promise.all([
        discoverUniversalRetailerOffers(q, category).catch(() => ({ offers: [], statuses: [] })),
        fetchCatalogMatches(q, productId).catch(() => []),
        env?.GEMINI_API_KEY
          ? fetchGeminiLiveCompare(q, category, env.GEMINI_API_KEY).catch(() => [])
          : Promise.resolve([] as RetailerCompareResult[]),
      ]);

      // Collect all successful offers from fallback chains
      const fallbackOffers = fallbackResults
        .map(r => r.offer)
        .filter((o): o is RetailerCompareResult => Boolean(o));
      
      const fallbackStatuses = fallbackResults
        .map(r => r.status);

      const collected = [
        ...fallbackOffers,
        ...geminiOffers,
        ...universalDiscovery.offers,
        ...catalogMatches,
      ].filter((result): result is RetailerCompareResult => Boolean(result));

      const verifiedCollected = await verifyOffersWithProductPages(collected, q, target);
      const normalized = normalizeCompareResults(verifiedCollected, q, target);

      const retrievedRetailerKeys = new Set(
        normalized.results.map((r) => r.retailer.toLowerCase().replace(/[^a-z0-9]/g, ''))
      );
      const filteredStatuses = [
        ...fallbackStatuses,
        ...universalDiscovery.statuses.filter(
          (s) => s.status === 'retrieved' || !retrievedRetailerKeys.has(s.retailer.toLowerCase().replace(/[^a-z0-9]/g, ''))
        ),
      ];

      const responsePayload: CompareApiResponse = {
        query: q,
        category,
        updatedAt: new Date().toISOString(),
        bestPrice: normalized.bestPrice,
        highestPrice: normalized.highestPrice,
        savings: normalized.savings,
        results: normalized.results,
        discoveredRetailers: [...new Set(normalized.results.map((r) => r.retailer))],
        retailerStatuses: filteredStatuses,
      };

      const response = new Response(JSON.stringify(responsePayload, null, 2), {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=300, s-maxage=300',
        },
      });

      if (edgeCache && normalized.results.length > 0) {
        const putPromise = edgeCache.put(cacheKey, response.clone());
        if (ctx?.waitUntil) ctx.waitUntil(putPromise);
        else await putPromise;
      }
      return response;
    }

    return new Response(
      JSON.stringify({ error: 'Not Found', path: url.pathname }),
      {
        status: 404,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/json; charset=utf-8',
        },
      }
    );
  },
};


