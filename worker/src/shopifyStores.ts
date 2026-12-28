/**
 * Official Indian Beauty D2C Shopify Store Registry + Approved-API Fetchers
 *
 * Strictly routes ALL external scraping through approved APIs:
 * - ScrapingAnt API (SCRAPINGANT_KEY) for Shopify store search/product JSON & PDP validation
 * - SerpApi (SERPAPI_KEY) for Google Shopping India backup discovery & multi-retailer comparison
 *
 * Never sends direct scraper traffic from Cloudflare/laptop to retailer pages,
 * never bypasses CAPTCHAs or robots.txt, and never logs or exposes API keys.
 */

import { correctBeautyTypos, foldProductText, isMultipackOrBundleText, isValidProductImageUrl } from './feedQuality.ts';
import { isDirectBeautyProductUrl, stripTrackingParams } from './retailers.ts';

export interface ShopifyD2CStore {
  id: string;
  brand: string;
  name: string;
  domain: string;
  aliases: string[];
  categories: Array<'skincare' | 'haircare' | 'makeup' | 'fragrance' | 'bodycare'>;
}

export const SHOPIFY_D2C_STORES: ShopifyD2CStore[] = [
  { id: 'minimalist', brand: 'Minimalist', name: 'Minimalist Official Store', domain: 'beminimalist.co', aliases: ['minimalist', 'be minimalist'], categories: ['skincare', 'haircare', 'bodycare'] },
  { id: 'plum', brand: 'Plum', name: 'Plum Official Store', domain: 'plumgoodness.com', aliases: ['plum', 'plum goodness'], categories: ['skincare', 'haircare', 'makeup', 'fragrance', 'bodycare'] },
  { id: 'reequil', brand: "Re'equil", name: "Re'equil Official Store", domain: 'reequil.com', aliases: ["re'equil", 'reequil', 're equil'], categories: ['skincare', 'haircare'] },
  { id: 'dotandkey', brand: 'Dot & Key', name: 'Dot & Key Official Store', domain: 'www.dotandkey.com', aliases: ['dot & key', 'dot and key', 'dot key', 'dotandkey'], categories: ['skincare', 'bodycare'] },
  { id: 'dermaco', brand: 'The Derma Co', name: 'The Derma Co Official Store', domain: 'thedermaco.com', aliases: ['the derma co', 'derma co', 'dermaco'], categories: ['skincare', 'haircare', 'bodycare'] },
  { id: 'aqualogica', brand: 'Aqualogica', name: 'Aqualogica Official Store', domain: 'aqualogica.in', aliases: ['aqualogica'], categories: ['skincare', 'fragrance', 'bodycare'] },
  { id: 'foxtale', brand: 'Foxtale', name: 'Foxtale Official Store', domain: 'foxtale.in', aliases: ['foxtale', 'fox tale'], categories: ['skincare', 'bodycare'] },
  { id: 'wishcare', brand: 'WishCare', name: 'WishCare Official Store', domain: 'www.mywishcare.com', aliases: ['wishcare', 'wish care', 'mywishcare'], categories: ['skincare', 'haircare', 'bodycare'] },
  { id: 'mamaearth', brand: 'Mamaearth', name: 'Mamaearth Official Store', domain: 'mamaearth.in', aliases: ['mamaearth', 'mama earth'], categories: ['skincare', 'haircare', 'makeup', 'fragrance', 'bodycare'] },
  { id: 'wow', brand: 'WOW Skin Science', name: 'WOW Skin Science Official Store', domain: 'www.buywow.in', aliases: ['wow', 'wow skin science', 'buywow'], categories: ['skincare', 'haircare', 'fragrance', 'bodycare'] },
  { id: 'bellavita', brand: 'Bella Vita', name: 'Bella Vita Official Store', domain: 'bellavitaorganic.com', aliases: ['bella vita', 'bellavita', 'bella vita organic'], categories: ['fragrance', 'skincare', 'bodycare'] },
  { id: 'deconstruct', brand: 'Deconstruct', name: 'Deconstruct Official Store', domain: 'thedeconstruct.in', aliases: ['deconstruct', 'the deconstruct'], categories: ['skincare', 'haircare'] },
  { id: 'consciouschemist', brand: 'Conscious Chemist', name: 'Conscious Chemist Official Store', domain: 'consciouschemist.com', aliases: ['conscious chemist'], categories: ['skincare', 'bodycare'] },
  { id: 'drsheths', brand: "Dr. Sheth's", name: "Dr. Sheth's Official Store", domain: 'www.drsheths.com', aliases: ["dr. sheth's", 'dr sheths', 'dr sheth', 'drsheths'], categories: ['skincare'] },
  { id: 'pilgrim', brand: 'Pilgrim', name: 'Pilgrim Official Store', domain: 'discoverpilgrim.com', aliases: ['pilgrim', 'discover pilgrim'], categories: ['skincare', 'haircare', 'fragrance'] },
  { id: 'swissbeauty', brand: 'Swiss Beauty', name: 'Swiss Beauty Official Store', domain: 'swissbeauty.in', aliases: ['swiss beauty', 'swissbeauty'], categories: ['makeup', 'skincare'] },
  { id: 'hyphen', brand: 'Hyphen', name: 'Hyphen Official Store', domain: 'letshyphen.com', aliases: ['hyphen', 'lets hyphen'], categories: ['skincare'] },
  { id: 'simple', brand: 'Simple', name: 'Simple Official Store', domain: 'www.simpleskincare.in', aliases: ['simple', 'simple skincare'], categories: ['skincare'] },
  { id: 'fixderma', brand: 'Fixderma', name: 'Fixderma Official Store', domain: 'www.fixderma.com', aliases: ['fixderma', 'fix derma'], categories: ['skincare', 'bodycare'] },
  { id: 'innovist', brand: 'Bare Anatomy', name: 'Innovist Official Store', domain: 'innovist.com', aliases: ['bare anatomy', 'chemist at play', 'innovist', 'sunscoop'], categories: ['haircare', 'skincare', 'bodycare'] },
  { id: 'lovebeautyandplanet', brand: 'Love Beauty & Planet', name: 'Love Beauty & Planet Official Store', domain: 'www.lovebeautyandplanet.in', aliases: ['love beauty and planet', 'love beauty & planet', 'lbp'], categories: ['haircare', 'bodycare'] },
  { id: 'kamaayurveda', brand: 'Kama Ayurveda', name: 'Kama Ayurveda Official Store', domain: 'www.kamaayurveda.in', aliases: ['kama ayurveda', 'kamaayurveda'], categories: ['skincare', 'haircare', 'fragrance'] },
  { id: 'forestessentials', brand: 'Forest Essentials', name: 'Forest Essentials Official Store', domain: 'www.forestessentialsindia.com', aliases: ['forest essentials', 'forestessentials'], categories: ['skincare', 'haircare', 'fragrance', 'bodycare'] },
];

export interface VerifiedShopifyVariantProduct {
  id: string;
  brand: string;
  title: string;
  category: string;
  quantity: string;
  shade?: string;
  price: number;
  mrp: number;
  discountPercent: number;
  inStock: boolean;
  url: string;
  imageUrl: string;
  retailer: string;
  domain: string;
  updatedAt: string;
  evidence: 'retailer_api';
  verified: true;
  source: 'live';
}

function normalizeImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  return isValidProductImageUrl(candidate) ? candidate : null;
}

function parsePositiveInr(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) && val > 0 ? Math.round(val * 100) / 100 : null;
  const cleaned = String(val ?? '').replace(/[₹,\s]|rs\.?|inr/gi, '').trim();
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? Math.round(num * 100) / 100 : null;
}

/**
 * Unwrap ScrapingAnt v2/general response which may return raw JSON text,
 * an HTML-wrapped `<pre>` JSON payload, or `{ html_content / content }`.
 */
export function parseScrapingAntJsonPayload(rawText: string, contentType = ''): any | null {
  const candidates: string[] = [];
  if (contentType.toLowerCase().includes('json')) {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object') {
        if ('product' in parsed || 'products' in parsed || 'resources' in parsed) return parsed;
        if (typeof parsed.html_content === 'string') candidates.push(parsed.html_content);
        if (typeof parsed.content === 'string') candidates.push(parsed.content);
      }
    } catch { /* Fall through */ }
  }
  candidates.push(rawText);
  for (const candidate of candidates) {
    const trimmed = candidate.trim();
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch { /* Try extracting JSON from HTML wrapper */ }
    const preMatch = trimmed.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i);
    if (preMatch) {
      try {
        const unescaped = preMatch[1]
          .replace(/&quot;/g, '"')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&#39;/g, "'");
        const parsed = JSON.parse(unescaped);
        if (parsed && typeof parsed === 'object') return parsed;
      } catch { /* Ignore */ }
    }
  }
  return null;
}

function extractVariantSize(text: string): string | null {
  if (!text || isMultipackOrBundleText(text)) return null;
  const matches = [...text.matchAll(/(?<![\w.])(\d+(?:\.\d+)?)\s*(kg|g|gm|grams?|ml|l|lit(?:re|er)s?)\b/gi)];
  const nonSpf = matches.filter((m) => !/\b(PA|SPF)\s*$/i.test(text.slice(0, m.index ?? 0)));
  if (nonSpf.length !== 1) return null;
  const rawAmt = Number(nonSpf[0][1]);
  if (!Number.isFinite(rawAmt) || rawAmt <= 0) return null;
  const rawUnit = nonSpf[0][2].toLowerCase();
  const isMass = rawUnit === 'kg' || rawUnit.startsWith('g');
  const multiplier = rawUnit === 'kg' || rawUnit === 'l' || rawUnit.startsWith('lit') ? 1000 : 1;
  return `${rawAmt * multiplier} ${isMass ? 'g' : 'ml'}`;
}

export function selectExactShopifyVariant(
  product: any,
  store: ShopifyD2CStore,
  options: { requestedSize?: string; allowMini?: boolean; allowCombo?: boolean; category?: string } = {}
): VerifiedShopifyVariantProduct | null {
  if (!product || typeof product !== 'object') return null;
  const title = String(product.title || '').trim();
  const handle = String(product.handle || '').trim();
  if (!title || !handle) return null;

  if (!options.allowCombo && (isMultipackOrBundleText(title) || isMultipackOrBundleText(handle))) {
    return null;
  }
  const wantsMini = Boolean(options.allowMini) || /\b(mini|travel|trial|sample|sachet)\b/i.test(title);
  if (!options.allowMini && /\b(mini|trial|sample|sachet)\b/i.test(title)) {
    return null;
  }

  const variants: any[] = Array.isArray(product.variants) ? product.variants : [];
  if (!variants.length) return null;

  const images: any[] = Array.isArray(product.images) ? product.images : [];
  const defaultImage = normalizeImageUrl(product.image?.src || images[0]?.src);

  const requestedNorm = options.requestedSize ? extractVariantSize(options.requestedSize) : null;
  const candidates: Array<{ variant: any; size: string | null; price: number; mrp: number; inStock: boolean; imageUrl: string; variantText: string; isMini: boolean }> = [];

  for (const variant of variants) {
    if (!variant || typeof variant !== 'object') continue;
    const variantText = [variant.title, variant.option1, variant.option2, variant.option3]
      .filter((v): v is string => typeof v === 'string' && v.trim() !== '' && v.trim().toLowerCase() !== 'default title')
      .filter((v, i, arr) => arr.indexOf(v) === i)
      .join(' ');
    if (!options.allowCombo && isMultipackOrBundleText(variantText)) continue;
    const isMini = /\b(mini|trial|sample|sachet)\b/i.test(variantText);
    if (!options.allowMini && isMini && !wantsMini) continue;

    const price = parsePositiveInr(variant.price);
    const compareAt = parsePositiveInr(variant.compare_at_price);
    // Hard rule #2: every verified price needs selling price AND MRP of the same exact variant.
    // If compare_at_price is omitted on an official D2C Shopify store, do NOT fabricate an MRP.
    if (!price || !compareAt || compareAt < price) continue;
    if (typeof variant.available !== 'boolean') continue;

    const size = extractVariantSize(variantText) || (variants.length === 1 ? extractVariantSize(title) : null);
    if (requestedNorm && size !== requestedNorm) continue;
    if (!requestedNorm && !size && options.category !== 'makeup') continue;

    const matchedImage = variant.featured_image?.src
      ? normalizeImageUrl(variant.featured_image.src)
      : images.find((img) => img?.id && variant.image_id && img.id === variant.image_id)?.src
        ? normalizeImageUrl(images.find((img) => img.id === variant.image_id).src)
        : images.find((img) => Array.isArray(img?.variant_ids) && variant.id && img.variant_ids.includes(variant.id))?.src
          ? normalizeImageUrl(images.find((img) => Array.isArray(img?.variant_ids) && img.variant_ids.includes(variant.id)).src)
          : defaultImage;

    if (!matchedImage) continue;

    candidates.push({
      variant,
      size,
      price,
      mrp: compareAt,
      inStock: variant.available === true,
      imageUrl: matchedImage,
      variantText: variantText || size || title,
      isMini,
    });
  }

  // Prefer in-stock, non-mini, standard exact-variant matches; if multiple standard sizes exist, pick the most standard (median/middle) rather than a mini!
  const inStock = candidates.filter((c) => c.inStock);
  const pool = inStock.length ? inStock : candidates;
  if (!pool.length) return null;

  const nonMini = pool.filter((c) => !c.isMini);
  const preferred = (nonMini.length ? nonMini : pool).sort((a, b) => {
    const sizeA = Number((a.size || '').split(' ')[0]) || 0;
    const sizeB = Number((b.size || '').split(' ')[0]) || 0;
    if (requestedNorm) return a.price - b.price;
    return sizeB - sizeA; // Prefer standard/full size over tiny trial size when user didn't request mini
  });

  const chosen = preferred[0];
  if (!chosen.size && !chosen.variantText) return null;

  const canonicalBase = `https://${store.domain}/products/${encodeURIComponent(handle)}`;
  const directUrl = chosen.variant.id
    ? `${canonicalBase}?variant=${encodeURIComponent(String(chosen.variant.id))}`
    : canonicalBase;
  if (!isDirectBeautyProductUrl(directUrl)) return null;

  const quantity = chosen.size || chosen.variantText;
  const discountPercent = chosen.mrp > chosen.price
    ? Math.round(((chosen.mrp - chosen.price) / chosen.mrp) * 100)
    : 0;
  const safeId = `shopify-${store.id}-${handle}-${String(chosen.variant.id || quantity)}`
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .slice(0, 96);

  return {
    id: safeId,
    brand: store.brand,
    title,
    category: options.category || store.categories[0] || 'skincare',
    quantity,
    shade: options.category === 'makeup' && chosen.variantText !== chosen.size ? chosen.variantText : undefined,
    price: chosen.price,
    mrp: chosen.mrp,
    discountPercent,
    inStock: chosen.inStock,
    url: stripTrackingParams(directUrl),
    imageUrl: chosen.imageUrl,
    retailer: store.name,
    domain: store.domain,
    updatedAt: new Date().toISOString(),
    evidence: 'retailer_api',
    verified: true,
    source: 'live',
  };
}

/** Pick which official D2C Shopify stores to query for a search string. */
export function selectTargetShopifyStores(query: string, detectedCategory: string, maxStores = 6): ShopifyD2CStore[] {
  const corrected = foldProductText(correctBeautyTypos(query));
  const brandMatched = SHOPIFY_D2C_STORES.filter((store) =>
    store.aliases.some((alias) => {
      const folded = foldProductText(alias);
      return folded.length >= 3 && ` ${corrected} `.includes(` ${folded} `);
    })
  );
  if (brandMatched.length > 0) return brandMatched.slice(0, maxStores);

  const category = (['skincare', 'haircare', 'makeup', 'fragrance', 'bodycare'].includes(detectedCategory)
    ? detectedCategory
    : 'skincare') as ShopifyD2CStore['categories'][number];
  const byCategory = SHOPIFY_D2C_STORES.filter((s) => s.categories.includes(category));
  return byCategory.slice(0, maxStores);
}

async function fetchViaScrapingAnt(targetUrl: string, apiKey: string, timeoutMs = 8000): Promise<Response | null> {
  if (!apiKey) return null;
  const endpoint = new URL('https://api.scrapingant.com/v2/general');
  endpoint.searchParams.set('url', targetUrl);
  endpoint.searchParams.set('x-api-key', apiKey);
  endpoint.searchParams.set('browser', 'false');
  endpoint.searchParams.set('timeout', '15');
  try {
    const resp = await fetch(endpoint.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });
    return resp.ok ? resp : null;
  } catch {
    return null;
  }
}

/**
 * Search official Indian D2C Shopify stores via ScrapingAnt API only.
 * Uses Shopify's read-only /search/suggest.json + /products/<handle>.json.
 */
export async function searchOfficialShopifyStores(
  query: string,
  detectedCategory: string,
  scrapingAntKey: string,
  options: { maxStores?: number; maxProductsPerStore?: number; requestedSize?: string } = {}
): Promise<VerifiedShopifyVariantProduct[]> {
  if (!scrapingAntKey) return [];
  const correctedQuery = correctBeautyTypos(query);
  const allowsCombo = /\b(combo|duo|trio|pack\s*of|set\s*of|kit)\b/i.test(correctedQuery);
  const allowsMini = /\b(mini|trial|travel|sample)\b/i.test(correctedQuery);
  const stores = selectTargetShopifyStores(correctedQuery, detectedCategory, options.maxStores ?? 6);
  const maxPerStore = options.maxProductsPerStore ?? 4;

  const storeResults = await Promise.allSettled(
    stores.map(async (store): Promise<VerifiedShopifyVariantProduct[]> => {
      const suggestUrl = `https://${store.domain}/search/suggest.json?q=${encodeURIComponent(correctedQuery)}&resources[type]=product&resources[limit]=${Math.max(4, maxPerStore * 2)}`;
      const resp = await fetchViaScrapingAnt(suggestUrl, scrapingAntKey, 8000);
      if (!resp) return [];
      const payload = parseScrapingAntJsonPayload(await resp.text(), resp.headers.get('content-type') || '');
      const suggested: any[] = payload?.resources?.results?.products || [];
      if (!Array.isArray(suggested) || !suggested.length) return [];

      const handles: string[] = [];
      for (const item of suggested) {
        const rawUrl = String(item?.url || '');
        const match = rawUrl.match(/\/products\/([a-zA-Z0-9_-]+)/);
        const handle = match?.[1] || String(item?.handle || '').trim();
        if (!handle || handles.includes(handle)) continue;
        if (!allowsCombo && isMultipackOrBundleText(`${item?.title || ''} ${handle}`)) continue;
        handles.push(handle);
        if (handles.length >= maxPerStore) break;
      }

      const verified = await Promise.allSettled(
        handles.map(async (handle) => {
          const prodUrl = `https://${store.domain}/products/${encodeURIComponent(handle)}.json`;
          const prodResp = await fetchViaScrapingAnt(prodUrl, scrapingAntKey, 8000);
          if (!prodResp) return null;
          const prodPayload = parseScrapingAntJsonPayload(await prodResp.text(), prodResp.headers.get('content-type') || '');
          return selectExactShopifyVariant(prodPayload?.product, store, {
            requestedSize: options.requestedSize,
            allowMini: allowsMini,
            allowCombo: allowsCombo,
            category: detectedCategory,
          });
        })
      );

      return verified
        .filter((r): r is PromiseFulfilledResult<VerifiedShopifyVariantProduct | null> => r.status === 'fulfilled')
        .map((r) => r.value)
        .filter((v): v is VerifiedShopifyVariantProduct => Boolean(v && v.inStock));
    })
  );

  return storeResults
    .filter((r): r is PromiseFulfilledResult<VerifiedShopifyVariantProduct[]> => r.status === 'fulfilled')
    .flatMap((r) => r.value);
}

/**
 * Search SerpApi Google Shopping India as backup / breadth source.
 * Only returns discovery candidates; direct PDP verification via ScrapingAnt
 * is still required before marking any offer verified_live.
 */
export async function searchSerpApiShopping(
  query: string,
  serpApiKey: string,
  limit = 10
): Promise<Array<{
  title: string;
  price: number;
  retailer: string;
  productId?: string;
  immersiveToken?: string;
  imageUrl: string | null;
  directUrl: string | null;
}>> {
  if (!serpApiKey) return [];
  const corrected = correctBeautyTypos(query);
  const endpoint = new URL('https://serpapi.com/search.json');
  endpoint.searchParams.set('engine', 'google_shopping');
  endpoint.searchParams.set('q', corrected);
  endpoint.searchParams.set('gl', 'in');
  endpoint.searchParams.set('hl', 'en');
  endpoint.searchParams.set('api_key', serpApiKey);

  try {
    const resp = await fetch(endpoint.toString(), { signal: AbortSignal.timeout(9000), cf: { cacheTtl: 86400, cacheEverything: true } } as RequestInit);
    if (!resp.ok) return [];
    const data = (await resp.json()) as any;
    const raw: any[] = Array.isArray(data?.shopping_results) ? data.shopping_results : [];
    const allowsCombo = /\b(combo|duo|trio|pack\s*of|set\s*of|kit)\b/i.test(corrected);

    const out: Array<{
      title: string;
      price: number;
      retailer: string;
      productId?: string;
      immersiveToken?: string;
      imageUrl: string | null;
      directUrl: string | null;
    }> = [];

    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const title = String(item.title || '').trim();
      const price = parsePositiveInr(item.extracted_price ?? item.price);
      const retailer = String(item.source || '').trim();
      if (!title || !price || !retailer) continue;
      if (!allowsCombo && isMultipackOrBundleText(title)) continue;
      const link = String(item.product_link || item.link || '');
      const directUrl = isDirectBeautyProductUrl(link) && !/google\./i.test(link) ? stripTrackingParams(link) : null;
      out.push({
        title,
        price,
        retailer,
        productId: typeof item.product_id === 'string' ? item.product_id : undefined,
        immersiveToken: typeof item.immersive_product_page_token === 'string' ? item.immersive_product_page_token : undefined,
        imageUrl: normalizeImageUrl(item.thumbnail),
        directUrl,
      });
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}

/** Resolve direct retailer offers for a specific Google Shopping item via SerpApi. */
export async function fetchSerpApiProductStores(
  serpApiKey: string,
  item: { productId?: string; immersiveToken?: string },
  limit = 6
): Promise<Array<{ retailer: string; title: string; price: number; url: string; inStockHint?: boolean }>> {
  if (!serpApiKey || (!item.immersiveToken && !item.productId)) return [];
  const endpoint = new URL('https://serpapi.com/search.json');
  endpoint.searchParams.set('engine', 'google_product');
  endpoint.searchParams.set('gl', 'in');
  endpoint.searchParams.set('hl', 'en');
  endpoint.searchParams.set('offer_view', 'true');
  endpoint.searchParams.set('api_key', serpApiKey);
  if (item.immersiveToken) endpoint.searchParams.set('page_token', item.immersiveToken);
  else if (item.productId) endpoint.searchParams.set('product_id', item.productId);

  try {
    const resp = await fetch(endpoint.toString(), { signal: AbortSignal.timeout(9000), cf: { cacheTtl: 86400, cacheEverything: true } } as RequestInit);
    if (!resp.ok) return [];
    const data = (await resp.json()) as any;
    const stores: any[] = Array.isArray(data?.product_results?.stores) ? data.product_results.stores : [];
    const out: Array<{ retailer: string; title: string; price: number; url: string; inStockHint?: boolean }> = [];
    for (const store of stores) {
      const url = String(store?.link || '').trim();
      const price = parsePositiveInr(store?.extracted_price ?? store?.price);
      const retailer = String(store?.name || '').trim();
      const title = String(store?.title || '').trim();
      if (!url || !price || !retailer || !title || !isDirectBeautyProductUrl(url)) continue;
      if (isMultipackOrBundleText(title) || isMultipackOrBundleText(url)) continue;
      const details = Array.isArray(store?.details_and_offers) ? store.details_and_offers.join(' ').toLowerCase() : '';
      const inStockHint = /in stock/.test(details) ? true : /out of stock|sold out/.test(details) ? false : undefined;
      out.push({ retailer, title, price, url: stripTrackingParams(url), inStockHint });
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}

/** Verify a direct retailer PDP URL exclusively via ScrapingAnt API. */
export async function fetchPdpHtmlViaScrapingAnt(
  targetUrl: string,
  scrapingAntKey: string,
  browser = false
): Promise<{ html: string; finalUrl: string } | null> {
  if (!scrapingAntKey || !isDirectBeautyProductUrl(targetUrl)) return null;
  const endpoint = new URL('https://api.scrapingant.com/v2/general');
  endpoint.searchParams.set('url', targetUrl);
  endpoint.searchParams.set('x-api-key', scrapingAntKey);
  endpoint.searchParams.set('browser', browser ? 'true' : 'false');
  endpoint.searchParams.set('timeout', '18');
  try {
    const resp = await fetch(endpoint.toString(), { signal: AbortSignal.timeout(12000) });
    if (!resp.ok) return null;
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    const raw = await resp.text();
    if (ct.includes('json')) {
      try {
        const data = JSON.parse(raw);
        const html = String(data.html_content || data.content || '');
        const finalUrl = String(data.url || targetUrl);
        return html ? { html, finalUrl } : null;
      } catch {
        return null;
      }
    }
    return raw ? { html: raw, finalUrl: targetUrl } : null;
  } catch {
    return null;
  }
}
