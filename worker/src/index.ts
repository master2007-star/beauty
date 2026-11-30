import {
  detectProductCategory,
  extractPublicProductMetadata,
  identifyRetailerFromUrl,
  isBlockedResponse,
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
  category?: string;
  updatedAt: string;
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
  productUrl: string | null; source: 'live' | 'snapshot';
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
    const text = `${item.brand || ''} ${item.productName || ''}`.toLowerCase();
    if (tokens.length && tokens.filter((token) => text.includes(token)).length / tokens.length < 0.4) continue;
    const offers = Array.isArray(item.offers) ? item.offers : [];
    const valid = offers.filter((offer: any) => offer.inStock !== false && parsePrice(offer.price));
    const prices = valid.map((offer: any) => parsePrice(offer.price) as number);
    const lowestPrice = prices.length ? Math.min(...prices) : null;
    const mrp = offers.map((offer: any) => parsePrice(offer.originalPrice)).filter(Boolean).sort((a: number, b: number) => b - a)[0] || null;
    const lowestOffer = valid.find((offer: any) => parsePrice(offer.price) === lowestPrice);
    const id = String(item.productId || item.id || item.productName).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    products.set(id, {
      id, title: item.productName || '', brand: item.brand || '', category: item.category || 'beauty',
      imageUrl: item.imageUrl || item.image || null, lowestPrice, mrp,
      discountPercent: mrp && lowestPrice && mrp > lowestPrice ? Math.round((mrp - lowestPrice) / mrp * 100) : 0,
      availableStores: [...new Set(valid.map((offer: any) => String(offer.storeName || offer.storeId || '')).filter(Boolean))] as string[],
      productUrl: lowestOffer?.resolvedUrl || lowestOffer?.purchaseUrl || null,
      source: valid.some((offer: any) => offer.sourceType === 'live') ? 'live' : 'snapshot',
    });
  }

  if (query) {
    const [tira, nykaa] = await Promise.all([
      fetch(`https://www.tirabeauty.com/ext/search/application/api/v1.0/products?q=${encodeURIComponent(query)}&page_size=12`, { headers: { ...COMMON_BROWSER_HEADERS, Accept: 'application/json', Origin: 'https://www.tirabeauty.com', Referer: 'https://www.tirabeauty.com/' }, signal: AbortSignal.timeout(4500) }).then((r) => r.ok ? r.json() as Promise<any> : null).catch(() => null),
      fetch(`https://www.nykaa.com/app-api/index.php/products/search?q=${encodeURIComponent(query)}&page=1`, { headers: { ...COMMON_BROWSER_HEADERS, Origin: 'https://www.nykaa.com', Referer: 'https://www.nykaa.com/' }, signal: AbortSignal.timeout(4500) }).then((r) => r.ok ? r.json() as Promise<any> : null).catch(() => null),
    ]);
    const live: Array<{ store: string; item: any }> = [
      ...(Array.isArray(tira?.items || tira?.products) ? (tira.items || tira.products).map((item: any) => ({ store: 'Tira Beauty', item })) : []),
      ...(Array.isArray(nykaa?.response?.products || nykaa?.response?.items) ? (nykaa.response.products || nykaa.response.items).map((item: any) => ({ store: 'Nykaa', item })) : []),
    ];
    for (const entry of live) {
      const item = entry.item;
      const title = item.name || item.title || '';
      const brand = item.brand?.name || item.brand || '';
      if (!title) continue;
      const text = normalizeProductText(`${brand} ${title}`);
      if (tokens.length && tokens.filter((token) => text.includes(token)).length / tokens.length < 0.4) continue;
      const isTira = entry.store === 'Tira Beauty';
      const inStock = isTira ? item.sellable !== false && item.is_in_stock !== false : item.is_saleable !== false && item.in_stock !== false;
      const price = inStock ? (isTira ? parsePrice(item.price?.effective?.min ?? item.price?.effective?.max ?? item.price?.effective ?? item.price?.min) : parsePrice(item.final_price || item.offer_price || item.discounted_price || item.price)) : null;
      const mrp = isTira ? parsePrice(item.price?.marked?.min ?? item.price?.marked?.max ?? item.price?.marked) : parsePrice(item.mrp || item.price);
      const imageUrl = item.medias?.[0]?.url || item.images?.[0] || item.imageUrl || item.media?.[0]?.url || null;
      const productUrl = isTira
        ? (item.slug ? `https://www.tirabeauty.com/product/${item.slug}` : `https://www.tirabeauty.com/search?q=${encodeURIComponent(query)}`)
        : (item.slug ? `https://www.nykaa.com/${String(item.slug).replace(/^\//, '')}` : item.id ? `https://www.nykaa.com/p/${item.id}` : `https://www.nykaa.com/search/result/?q=${encodeURIComponent(query)}`);
      const id = `${entry.store}-${item.id || item.slug || title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const normalizedTitle = normalizeProductText(title);
      const existing = [...products.values()].find((product) => {
        const catalogTitle = normalizeProductText(product.title);
        const sameBrand = !brand || !product.brand || product.brand.toLowerCase() === brand.toLowerCase();
        return Boolean(normalizedTitle && catalogTitle && sameBrand && (catalogTitle.includes(normalizedTitle) || normalizedTitle.includes(catalogTitle)));
      });
      const mergedPrice = existing?.lowestPrice && price ? Math.min(existing.lowestPrice, price) : existing?.lowestPrice || price;
      const mergedMrp = Math.max(existing?.mrp || 0, mrp || 0) || null;
      const mergedStores = [...new Set([...(existing?.availableStores || []), ...(price ? [entry.store] : [])])];
      products.set(existing?.id || id, {
        id: existing?.id || id,
        title: existing?.title || title,
        brand: existing?.brand || brand,
        category: existing?.category || 'beauty',
        imageUrl: imageUrl || existing?.imageUrl || null,
        lowestPrice: mergedPrice,
        mrp: mergedMrp,
        discountPercent: mergedMrp && mergedPrice && mergedMrp > mergedPrice ? Math.round((mergedMrp - mergedPrice) / mergedMrp * 100) : 0,
        availableStores: mergedStores,
        productUrl: price ? productUrl : existing?.productUrl || productUrl,
        source: 'live',
      });
    }

    // Universal Indian web discovery + Gemini Google Search grounding
    const detectedCategory = detectProductCategory(query);
    const [universalDiscovery, geminiProducts] = await Promise.all([
      discoverUniversalRetailerOffers(query, detectedCategory, { allowMultiplePerDomain: true }).catch(() => ({
        offers: [] as RetailerCompareResult[],
        statuses: [] as RetailerStatusEntry[],
      })),
      geminiApiKey
        ? fetchGeminiLiveSearch(query, detectedCategory, geminiApiKey).catch(() => [])
        : Promise.resolve([] as SearchProduct[]),
    ]);

    for (const gp of geminiProducts) {
      const cleanTitle = gp.title.trim();
      if (!cleanTitle) continue;
      const norm = normalizeProductText(`${gp.brand} ${cleanTitle}`);
      const existing = [...products.values()].find((p) => {
        const pNorm = normalizeProductText(`${p.brand} ${p.title}`);
        return pNorm && norm && (pNorm.includes(norm) || norm.includes(pNorm));
      });
      const mergedPrice =
        existing?.lowestPrice && gp.lowestPrice
          ? Math.min(existing.lowestPrice, gp.lowestPrice)
          : gp.lowestPrice || existing?.lowestPrice || null;
      const mergedMrp = Math.max(existing?.mrp || 0, gp.mrp || 0) || null;
      const mergedStores = [...new Set([...(existing?.availableStores || []), ...gp.availableStores])];
      products.set(existing?.id || gp.id, {
        id: existing?.id || gp.id,
        title: existing?.title || cleanTitle,
        brand: existing?.brand || gp.brand,
        category: existing?.category || gp.category || detectedCategory,
        imageUrl: existing?.imageUrl || gp.imageUrl || null,
        lowestPrice: mergedPrice,
        mrp: mergedMrp,
        discountPercent: mergedMrp && mergedPrice && mergedMrp > mergedPrice ? Math.round(((mergedMrp - mergedPrice) / mergedMrp) * 100) : 0,
        availableStores: mergedStores,
        productUrl: gp.productUrl || existing?.productUrl || null,
        source: 'live',
      });
    }

    for (const offer of universalDiscovery.offers) {
      const cleanTitle = offer.title.trim();
      if (!cleanTitle) continue;
      const norm = normalizeProductText(cleanTitle);
      const existing = [...products.values()].find((p) => {
        const pNorm = normalizeProductText(`${p.brand} ${p.title}`);
        return pNorm && norm && (pNorm.includes(norm) || norm.includes(pNorm));
      });
      const id = `web-${offer.retailer}-${cleanTitle}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 72);
      const mergedPrice = existing?.lowestPrice && offer.price ? Math.min(existing.lowestPrice, offer.price) : existing?.lowestPrice || offer.price;
      const mergedMrp = Math.max(existing?.mrp || 0, offer.mrp || 0) || null;
      const mergedStores = [...new Set([...(existing?.availableStores || []), offer.retailer])];
      products.set(existing?.id || id, {
        id: existing?.id || id,
        title: existing?.title || cleanTitle,
        brand: existing?.brand || query.split(' ')[0] || 'India',
        category: existing?.category || detectedCategory,
        imageUrl: existing?.imageUrl || offer.imageUrl || null,
        lowestPrice: mergedPrice,
        mrp: mergedMrp,
        discountPercent: mergedMrp && mergedPrice && mergedMrp > mergedPrice ? Math.round((mergedMrp - mergedPrice) / mergedMrp * 100) : 0,
        availableStores: mergedStores,
        productUrl: existing?.productUrl || offer.url,
        source: 'live',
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

/** Keep search results unique and put products with a valid available price first. */
export function rankSearchProducts(products: SearchProduct[], query = ''): SearchProduct[] {
  const tokens = normalizeProductText(query).split(' ').filter((token) => token.length > 1);
  const unique: SearchProduct[] = [];
  for (const candidate of products) {
    const title = String(candidate.title || '').trim();
    if (!title) continue;
    const candidateText = normalizeProductText(`${candidate.brand} ${title}`);
    if (tokens.length && tokens.filter((token) => candidateText.includes(token)).length / tokens.length < 0.35) continue;
    const duplicateIndex = unique.findIndex((item) => {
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
    unique[duplicateIndex] = {
      ...current,
      brand: current.brand || candidate.brand,
      imageUrl: current.imageUrl || candidate.imageUrl,
      productUrl: current.productUrl || candidate.productUrl,
      lowestPrice: lowestPrice || null,
      mrp,
      source: current.source === 'live' || candidate.source === 'live' ? 'live' : 'snapshot',
      availableStores: [...new Set([...current.availableStores, ...candidate.availableStores])],
      discountPercent: mrp && lowestPrice && mrp > lowestPrice ? Math.round((mrp - lowestPrice) / mrp * 100) : 0,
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
 * Extract price and MRP from freeform search snippet text
 */
function extractPricesFromText(text: string): { price: number | null; mrp: number | null } {
  let mrp: number | null = null;
  let price: number | null = null;

  // Search for explicit MRP patterns first
  const mrpMatch = text.match(/(?:m\.?r\.?p\.?|original price|was|list price)[\s:₹rs\.]*([\d,]+)/i);
  if (mrpMatch) {
    mrp = parsePrice(mrpMatch[1]);
  }

  // Find all currency occurrences
  const matches = [...text.matchAll(/(?:₹|rs\.?|inr)\s*([\d,]+)/gi)];
  for (const m of matches) {
    const val = parsePrice(m[1]);
    if (val && val !== mrp) {
      price = val;
      break;
    }
  }

  if (!price && matches.length > 0) {
    price = parsePrice(matches[0][1]);
  }

  if (price && mrp && mrp < price) {
    // Swap if inverted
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
        updatedAt: offer.lastUpdated || offer.lastChecked || data.updatedAt || new Date().toISOString(),
      });
    }
    return out;
  } catch {
    return [];
  }
}

/** Normalize offers so invalid prices never win and stock status controls deal ranking. */
export function normalizeCompareResults(results: RetailerCompareResult[]) {
  const byRetailer = new Map<string, RetailerCompareResult>();
  for (const candidate of results) {
    const price = parsePrice(candidate.price);
    if (!candidate.retailer?.trim() || !price) continue;
    const mrp = parsePrice(candidate.mrp);
    const normalized: RetailerCompareResult = {
      ...candidate,
      price,
      mrp: mrp && mrp >= price ? mrp : null,
      discountPercent: mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0,
      inStock: candidate.inStock === true,
      url: candidate.url || candidate.productUrl || '',
      productUrl: candidate.productUrl || candidate.url || '',
    };
    const key = candidate.retailer.toLowerCase().replace(/[^a-z0-9]/g, '');
    const previous = byRetailer.get(key);
    const candidateIsBetter = !previous
      || (normalized.inStock && !previous.inStock)
      || (normalized.inStock === previous.inStock && normalized.price < previous.price)
      || (normalized.inStock === previous.inStock && normalized.price === previous.price && normalized.source === 'live' && previous.source !== 'live');
    if (candidateIsBetter) byRetailer.set(key, normalized);
  }
  const normalized = [...byRetailer.values()].sort((a, b) => Number(b.inStock) - Number(a.inStock) || a.price - b.price);
  const inStock = normalized.filter((offer) => offer.inStock && offer.price > 0);
  const bestPrice = inStock.length ? inStock[0].price : null;
  const highestPrice = inStock.length ? Math.max(...inStock.map((offer) => offer.price)) : null;
  return { results: normalized, bestPrice, highestPrice, savings: bestPrice !== null && highestPrice !== null ? Math.max(0, highestPrice - bestPrice) : 0 };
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
        const p = products[0];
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
        const p = products[0];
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
            inStock: p.in_stock !== false,
            source: 'live',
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
        verificationStatus: 'verified_live',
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
          verificationStatus: 'verified_live' as const,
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
      verified: true,
      verificationStatus: 'verified_live',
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
  return new Request(`${origin}/__edge_cache/v3.2/${endpoint}?${qs.toString()}`, { method: 'GET' });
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
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=21600, s-maxage=21600' },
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

      // Concurrently query Indian beauty store handlers + Gemini Google Search grounding + public beauty discovery
      const [tiraRes, nykaaRes, amazonRes, purplleRes, myntraRes, catalogMatches, universalDiscovery, geminiOffers] =
        await Promise.all([
          fetchTira(q).catch(() => null),
          fetchNykaa(q).catch(() => null),
          fetchAmazon(q).catch(() => null),
          fetchPurplle(q).catch(() => null),
          fetchMyntra(q).catch(() => null),
          fetchCatalogMatches(q, productId).catch(() => []),
          discoverUniversalRetailerOffers(q, category).catch(() => ({ offers: [], statuses: [] })),
          env?.GEMINI_API_KEY
            ? fetchGeminiLiveCompare(q, category, env.GEMINI_API_KEY).catch(() => [])
            : Promise.resolve([] as RetailerCompareResult[]),
        ]);

      const normalized = normalizeCompareResults(
        [
          ...geminiOffers,
          tiraRes,
          nykaaRes,
          amazonRes,
          purplleRes,
          myntraRes,
          ...universalDiscovery.offers,
          ...catalogMatches,
        ].filter((result): result is RetailerCompareResult => Boolean(result))
      );

      const retrievedRetailerKeys = new Set(
        normalized.results.map((r) => r.retailer.toLowerCase().replace(/[^a-z0-9]/g, ''))
      );
      const filteredStatuses = universalDiscovery.statuses.filter(
        (s) => s.status === 'retrieved' || !retrievedRetailerKeys.has(s.retailer.toLowerCase().replace(/[^a-z0-9]/g, ''))
      );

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
          'Cache-Control': 'public, max-age=21600, s-maxage=21600',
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
