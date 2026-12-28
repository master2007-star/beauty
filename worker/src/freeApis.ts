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
  const url = cleanText(value);
  return /^https:\/\//i.test(url) ? url : null;
}

/** Parse an Open Beauty Facts search payload. Only rows with a real name,
 * brand and the product's own front image survive — no image, no card. */
export function parseOpenBeautyFacts(payload: unknown, limit = 24): CatalogueProduct[] {
  const rows = (payload as any)?.products;
  if (!Array.isArray(rows)) return [];
  const out: CatalogueProduct[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const title = cleanText(row?.product_name_en) || cleanText(row?.product_name) || cleanText(row?.generic_name);
    const brand = cleanText(row?.brands).split(',')[0].trim();
    const imageUrl = httpsUrl(row?.image_front_url) || httpsUrl(row?.image_url);
    const code = cleanText(row?.code);
    if (!title || title.length < 4 || !brand || !imageUrl || !code) continue;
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

export async function fetchOpenBeautyFacts(query: string, limit = 24): Promise<CatalogueProduct[]> {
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
    const price = parseInrPrice(row?.extracted_price ?? row?.price);
    const url = httpsUrl(row?.link) || httpsUrl(row?.product_link);
    if (!title || !retailer || !price || !url) continue;
    const isGoogleLink = /(^|\.)google\./i.test(new URL(url).hostname);
    const pageToken = cleanText(row?.immersive_product_page_token) || undefined;
    if (isGoogleLink && !pageToken) continue;
    const oldPrice = parseInrPrice(row?.extracted_old_price ?? row?.old_price);
    out.push({
      retailer,
      title,
      price,
      mrp: oldPrice && oldPrice > price ? oldPrice : null,
      imageUrl: httpsUrl(row?.thumbnail),
      url,
      variantDetected: sizeFromTitle(title),
      updatedAt: now.toISOString(),
      evidence: 'google_shopping',
      pageToken,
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
    const url = httpsUrl(row?.link);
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
    const key = `${offer.retailer}|${offer.title}|${offer.price}`.toLowerCase();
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
        let url = httpsUrl(store?.link);
        if (url) {
          try {
            const redirect = new URL(url).searchParams.get('redirect');
            if (redirect && /^https:\/\//i.test(redirect)) url = redirect;
          } catch { /* keep original link */ }
        }
        const price = parseInrPrice(store?.extracted_price ?? store?.price) ?? offer.price;
        if (!url || /(^|\.)google\./i.test(new URL(url).hostname)) continue;
        const title = cleanText(product.title) || offer.title;
        resolved.push({
          ...offer,
          retailer: cleanText(store?.name) || offer.retailer,
          title,
          brand: cleanText(product.brand) || offer.brand,
          price,
          url,
          variantDetected: sizeFromTitle(title) || offer.variantDetected,
          pageToken: undefined,
        });
      }
    } catch { /* A failed resolution drops the row; never show a Google link as a retailer link. */ }
  }
  return resolved;
}

export async function fetchGoogleShoppingIndia(
  query: string,
  keys: { serpApiKey?: string; serperApiKey?: string },
  resolveLimit = 4,
): Promise<ShoppingOffer[]> {
  if (keys.serpApiKey) {
    const params = new URLSearchParams({
      engine: 'google_shopping', q: query, gl: 'in', hl: 'en', api_key: keys.serpApiKey,
    });
    const response = await fetch(`https://serpapi.com/search.json?${params}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
      cf: { cacheTtl: 86400, cacheEverything: true },
    } as any);
    if (!response.ok) return [];
    return resolveSerpApiDirectLinks(parseSerpApiShopping(await response.json()), keys.serpApiKey, resolveLimit);
  }
  if (keys.serperApiKey) {
    const response = await fetch('https://google.serper.dev/shopping', {
      method: 'POST',
      headers: { 'X-API-KEY': keys.serperApiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query, gl: 'in', hl: 'en' }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return [];
    return parseSerperShopping(await response.json());
  }
  return [];
}
