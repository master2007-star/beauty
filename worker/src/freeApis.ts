import { coversProductName, isValidProductImageUrl, isMultipackOrBundleText } from './feedQuality.ts';
/**
 * Free beauty data APIs for PriceWise.
 *
 * - Open Beauty Facts: free open catalogue (ODbL data, CC-BY-SA images),
 *   no signup and no API key. Real products with their own front images.
 *   It has NO prices, so rows from here never carry an invented price.
 * - SerpApi Google Shopping (gl=in): real India retailer listings in INR.
 *   Free tier is 250 searches/month. The key lives only in Worker/GitHub
 *   secrets. Listings are labelled possible_match / cached_live: Google
 *   Shopping alone never proves exact variant + stock, so nothing here is
 *   ever marked verified_live.
 * - Serper.dev Google Shopping: same idea, 2,500 one-time free credits.
 *   Used only when SERPER_API_KEY is set and SerpApi is not.
 */

export interface CatalogueProduct {
  id: string;
  title: string;
  brand: string;
  quantity?: string;
  imageUrl: string;
  productUrl: string;
  barcode?: string;
  catalogueSource: 'open_beauty_facts';
}

export interface ShoppingOffer {
  retailer: string;
  title: string;
  brand?: string;
  price: number;
  mrp: number | null;
  imageUrl: string | null;
  url: string;
  variantDetected?: string;
  updatedAt: string;
  evidence: 'google_shopping';
  /** SerpApi immersive token used to resolve the direct retailer link. */
  pageToken?: string;
}

const OBF_USER_AGENT = 'PriceWise/1.0 (India beauty price comparison; contact oreo63@muse.ai)';

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function httpsUrl(value: unknown): string | null {
  try {
    const url = new URL(cleanText(value));
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

/** Parse an Open Beauty Facts search payload. Only rows with a real name,
 * brand and the product's own front image survive — no image, no card. */
export function parseOpenBeautyFacts(payload: unknown, limit = 50): CatalogueProduct[] {
  const rows = (payload as any)?.products;
  if (!Array.isArray(rows)) return [];
  const out: CatalogueProduct[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const title = cleanText(row?.product_name_en) || cleanText(row?.product_name);
    const brand = cleanText(row?.brands).split(',')[0].trim();
    const imageUrl = httpsUrl(row?.image_front_url) || httpsUrl(row?.image_url);
    const code = cleanText(row?.code);
    if (!title || title.length < 4 || !brand || !imageUrl || !isValidProductImageUrl(imageUrl) || !code) continue;
    if (seen.has(code)) continue;
    seen.add(code);
    out.push({
      id: `obf-${code}`,
      title,
      brand,
      quantity: cleanText(row?.quantity) || undefined,
      imageUrl,
      productUrl: `https://world.openbeautyfacts.org/product/${encodeURIComponent(code)}`,
      barcode: code,
      catalogueSource: 'open_beauty_facts',
    });
    if (out.length >= limit) break;
  }
  return out;
}

export async function fetchOpenBeautyFacts(query: string, limit = 50): Promise<CatalogueProduct[]> {
  const params = new URLSearchParams({
    search_terms: query,
    search_simple: '1',
    action: 'process',
    json: '1',
    page_size: String(Math.min(Math.max(limit * 2, 24), 50)),
    fields: 'code,product_name,product_name_en,generic_name,brands,quantity,image_front_url,image_url',
  });
  const response = await fetch(`https://world.openbeautyfacts.org/cgi/search.pl?${params}`, {
    headers: { 'User-Agent': OBF_USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
    cf: { cacheTtl: 3600, cacheEverything: true },
  } as any);
  if (!response.ok) return [];
  return parseOpenBeautyFacts(await response.json(), limit);
}

function parseInrPrice(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
  const text = cleanText(value).replace(/,/g, '');
  const match = text.match(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)/i);
  if (!match) return null;
  const num = Math.round(parseFloat(match[1]));
  return num > 0 ? num : null;
}

function sizeFromTitle(title: string): string | undefined {
  const match = title.match(/\b(\d+(?:\.\d+)?)\s*(ml|g|gm|kg|l)\b/i);
  return match ? `${match[1]} ${match[2].toLowerCase() === 'gm' ? 'g' : match[2].toLowerCase()}` : undefined;
}

function destination(value: unknown) {
  const raw = httpsUrl(value);
  if (!raw) return null;
  const url = new URL(raw);
  if (/^(?:www\.)?google\.(?:com|co\.in)$/.test(url.hostname)) {
    for (const key of ['url', 'q', 'redirect', 'adurl']) {
      const direct = httpsUrl(url.searchParams.get(key));
      if (direct) return direct;
    }
  }
  return raw;
}

/** Parse SerpApi google_shopping results. Only INR-priced rows with a
 * direct retailer link survive; Google redirect links are dropped so a
 * price is never shown without a real destination. */
export function parseSerpApiShopping(payload: unknown, now = new Date()): ShoppingOffer[] {
  const rows = (payload as any)?.shopping_results;
  if (!Array.isArray(rows)) return [];
  const out: ShoppingOffer[] = [];
  for (const row of rows) {
    const title = cleanText(row?.title);
    const retailer = cleanText(row?.source);
    if (/[$€£]|\b(?:USD|GBP|EUR)\b/i.test(row?.price || '')) continue;
    const price = parseInrPrice(row?.extracted_price ?? row?.price);
    const links = [destination(row?.link), destination(row?.product_link)];
    const url = links.find(link => link && !/(^|\.)google\./i.test(new URL(link).hostname)) || links.find(Boolean);
    if (!title || !retailer || !price || !url) continue;
    const isGoogleLink = /(^|\.)google\./i.test(new URL(url).hostname);
    const pageToken = cleanText(row?.immersive_product_page_token) || undefined;
    if (isGoogleLink && !pageToken) continue;
    const mrp = parseInrPrice(row?.mrp); // A former selling price does not establish MRP.
    out.push({
      retailer,
      title,
      price,
      mrp: mrp && mrp >= price ? mrp : null,
      imageUrl: httpsUrl(row?.thumbnail),
      url,
      variantDetected: sizeFromTitle(title),
      updatedAt: now.toISOString(),
      evidence: 'google_shopping',
      pageToken: isGoogleLink ? pageToken : undefined,
    });
  }
  return out;
}

/** Parse Serper.dev shopping results (same honesty rules as SerpApi). */
export function parseSerperShopping(payload: unknown, now = new Date()): ShoppingOffer[] {
  const rows = (payload as any)?.shopping;
  if (!Array.isArray(rows)) return [];
  const out: ShoppingOffer[] = [];
  for (const row of rows) {
    const title = cleanText(row?.title);
    const retailer = cleanText(row?.source);
    const price = parseInrPrice(row?.price);
    const url = destination(row?.link);
    if (!title || !retailer || !price || !url) continue;
    if (/(^|\.)google\./i.test(new URL(url).hostname)) continue;
    out.push({
      retailer,
      title,
      price,
      mrp: null,
      imageUrl: httpsUrl(row?.imageUrl),
      url,
      variantDetected: sizeFromTitle(title),
      updatedAt: now.toISOString(),
      evidence: 'google_shopping',
    });
  }
  return out;
}

async function resolveSerpApiDirectLinks(offers: ShoppingOffer[], apiKey: string, limit: number): Promise<ShoppingOffer[]> {
  const seen = new Set<string>();
  const unique = offers.filter(offer => {
    const key = `${offer.url}|${offer.retailer}|${offer.title}|${offer.price}`.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const resolved: ShoppingOffer[] = [];
  let budget = limit;
  for (const offer of unique) {
    const direct = !/(^|\.)google\./i.test(new URL(offer.url).hostname);
    if (direct) { resolved.push(offer); continue; }
    if (!offer.pageToken || budget <= 0) continue;
    budget -= 1;
    try {
      const params = new URLSearchParams({
        engine: 'google_immersive_product', page_token: offer.pageToken, api_key: apiKey,
      });
      const response = await fetch(`https://serpapi.com/search.json?${params}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
        cf: { cacheTtl: 86400, cacheEverything: true },
      } as any);
      if (!response.ok) continue;
      const data = await response.json() as any;
      const product = data?.product_results || {};
      const stores = Array.isArray(product.stores) ? product.stores : [];
      for (const store of stores) {
        const url = destination(store?.link);
        if (!cleanText(store?.name) || /[$€£]|\b(?:USD|GBP|EUR)\b/i.test(store?.price || '')) continue;
        const price = parseInrPrice(store?.extracted_price ?? store?.price);
        if (!price || !url || /(^|\.)google\./i.test(new URL(url).hostname)) continue;
        const title = cleanText(store.title) || cleanText(product.title) || offer.title;
        if (isMultipackOrBundleText(title)) continue;
        const size = sizeFromTitle(title);
        if (size && offer.variantDetected && size !== offer.variantDetected) continue;
        // Seller copy often adds benefits or shipping text. Preserve its actual
        // title and size so downstream matching can check the selected variant.
        const base = (text: string) => text.replace(/\b\d+(?:\.\d+)?\s*(?:gm?|ml|kg|l)\b/gi, '');
        if (!coversProductName(base(offer.title), [product.brand, base(title)].join(' '))) continue;
        resolved.push({
          ...offer,
          mrp: null,
          retailer: cleanText(store?.name) || offer.retailer,
          title,
          brand: cleanText(product.brand) || offer.brand,
          price,
          url,
          variantDetected: size,
          pageToken: undefined,
        });
      }
    } catch { /* A failed resolution drops the row; never show a Google link as a retailer link. */ }
  }
  return resolved;
}

export interface ShoppingFeed {
  offers: ShoppingOffer[];
  photos: Array<{ title: string; brand: string; imageUrl: string; quantity?: string }>;
}

export async function fetchGoogleShoppingIndia(
  query: string,
  keys: { serpApiKey?: string; serperApiKey?: string },
  resolveLimit = 1,
): Promise<ShoppingFeed> {
  if (keys.serpApiKey) {
    const params = new URLSearchParams({
      engine: 'google_shopping', q: query, gl: 'in', hl: 'en', api_key: keys.serpApiKey,
    });
    const response = await fetch(`https://serpapi.com/search.json?${params}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
      cf: { cacheTtl: 86400, cacheEverything: true },
    } as any);
    if (!response.ok) return { offers: [], photos: [] };
    const data = await response.json() as { shopping_results?: any[] };
    // Keep exact listing thumbnails even when the one-detail budget runs out.
    // These identities never carry a price, Google URL or opaque page token.
    const photos: ShoppingFeed['photos'] = [];
    for (const row of Array.isArray(data?.shopping_results) ? data.shopping_results : []) {
      const title = cleanText(row?.title);
      const imageUrl = httpsUrl(row?.thumbnail);
      if (!title || !imageUrl || !isValidProductImageUrl(imageUrl) || isMultipackOrBundleText(title)) continue;
      photos.push({ title, brand: cleanText(row.brand), imageUrl, quantity: sizeFromTitle(title) });
    }
    const observed = new Date(Date.now() - (Number(response.headers.get('age')) || 0) * 1000);
    const offers = await resolveSerpApiDirectLinks(parseSerpApiShopping(data, observed), keys.serpApiKey, resolveLimit);
    return { offers, photos };
  }
  if (keys.serperApiKey) {
    const response = await fetch('https://google.serper.dev/shopping', {
      method: 'POST',
      headers: { 'X-API-KEY': keys.serperApiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query, gl: 'in', hl: 'en' }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return { offers: [], photos: [] };
    return { offers: parseSerperShopping(await response.json()), photos: [] };
  }
  return { offers: [], photos: [] };
}
