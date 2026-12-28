import { snapshotIdentities } from './snapshotIdentities.ts';
import { discoveryIdentities } from './discovery.ts';
import { fetchGoogleShoppingIndia, fetchOpenBeautyFacts, type ShoppingFeed } from './freeApis.ts';
import {
  correctBeautyTypos,
  coversProductName,
  foldProductText,
  isMultipackOrBundleText,
  isValidProductImageUrl,
  plausibleQuote,
  plausibleQuotes,
} from './feedQuality.ts';
import {
  detectProductCategory,
  fetchRetailer,
  KNOWN_INDIAN_RETAILERS,
  extractPublicProductMetadata,
  identifyRetailerFromUrl,
  isBlockedResponse,
  isDirectBeautyProductUrl,
  isNonBeautyQuery,
  matchChunkToRetailer,
  stripTrackingParams,
  UNSUPPORTED_BEAUTY_MESSAGE,
  unwrapGroundingRedirect,
} from './retailers.ts';
import {
  fetchPdpHtmlViaScrapingAnt,
  parseScrapingAntJsonPayload,
  searchOfficialShopifyStores,
  selectExactShopifyVariant,
  SHOPIFY_D2C_STORES,
  type VerifiedShopifyVariantProduct,
} from './shopifyStores.ts';

export interface Env {
  GEMINI_API_KEY?: string;
  SERPAPI_KEY?: string;
  SERPER_API_KEY?: string;
  SCRAPINGANT_KEY?: string;
  CATALOGUE_KV?: {
    get(key: string): Promise<string | null>;
    put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  };
}

/**
 * PriceWise India - Cloudflare Worker Universal Edge Search & Live Price Comparison API
 *
 * Provides GET /api/search?q=<query>, GET /api/compare?q=<query>, and GET /api/catalogue.
 * Approved-API priority:
 * - Official Indian beauty D2C Shopify stores first via ScrapingAnt API (SCRAPINGANT_KEY)
 * - SerpApi Google Shopping India backup (SERPAPI_KEY) with ScrapingAnt PDP verification
 * - Auto-caches & persists verified exact-variant in-stock products with real images
 * - Merges with GitHub live-prices.json snapshot for scheduled catalogue refreshes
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
  evidence?: 'retailer_api' | 'product_page' | 'search_snippet' | 'gemini_grounding' | 'snapshot' | 'google_shopping';
  shippingFee?: number | null;
  totalCost?: number | null;
  category?: string;
  updatedAt: string;
  stockKnown?: boolean;
}

type ObservedOffer = Pick<RetailerCompareResult, 'source' | 'evidence' | 'url' | 'stockKnown'> & { updatedAt?: string };

function hasVerifiedEvidence(offer: ObservedOffer): boolean {
  const age = Date.now() - Date.parse(offer.updatedAt || '');
  return offer.source === 'live' && offer.stockKnown !== false && isDirectBeautyProductUrl(offer.url)
    && age >= -60000 && age <= 86400000
    && (offer.evidence === 'retailer_api' || (offer.evidence === 'product_page' && identifyRetailerFromUrl(offer.url)?.id !== 'tira'));
}

function listingKey(url: string): string {
  const parsed = new URL(stripTrackingParams(url));
  parsed.searchParams.sort();
  return parsed.hostname.replace(/^www\./, '') + parsed.pathname.replace(/\/$/, '') + parsed.search;
}

function apiListings(offers: ObservedOffer[]): Set<string> {
  return new Set(offers.filter(offer => offer.evidence === 'retailer_api' && hasVerifiedEvidence(offer)).map(offer => listingKey(offer.url)));
}

function observedAt(response: Response): string {
  const age = Number(response.headers.get('age'));
  return new Date(Date.now() - (Number.isSafeInteger(age) && age > 0 ? Math.min(Date.now(), age * 1000) : 0)).toISOString();
}

function tiraSellingPrice(item: any): number | null {
  const effective = item.price?.effective;
  const min = parsePrice(effective?.min ?? effective);
  const max = parsePrice(effective?.max);
  return (effective?.currency_code && effective.currency_code !== 'INR') || (min && max && min !== max) ? null : min ?? max;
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
  searchLinks?: { retailer: string; url: string }[];
}

interface SearchProduct {
  qualifies?: boolean;
  catalogueSource?: 'open_beauty_facts' | 'google_shopping';
  priceStatus?: 'verified_live' | 'snapshot' | 'cached' | 'pending'; priceCheckedAt?: string;
  id: string; title: string; brand: string; category: string; imageUrl: string | null;
  lowestPrice: number | null; mrp: number | null; discountPercent: number; availableStores: string[];
  productUrl: string | null; source: 'live' | 'snapshot'; quantity?: string;
  offers?: Array<{
    retailer: string; title: string; price: number; mrp: number | null; inStock: boolean;
    url: string; source: 'live' | 'snapshot'; matchClassification: 'verified_match' | 'possible_match';
    verificationStatus: 'verified_live' | 'cached_live' | 'snapshot'; variantDetected?: string; updatedAt?: string;
    evidence?: RetailerCompareResult['evidence'];
  }>;
}

function fullProductTitle(item: any): string {
  const titles = [item.name, item.title, item.productName, item.product_name].filter((v): v is string => typeof v === 'string' && Boolean(v.trim()));
  return titles.find(v => !/…|\.{3}/.test(v)) || titles[0] || '';
}

function isRecordedSnapshot(offer: any): boolean {
  return offer.sourceType !== 'demo' && offer.status !== 'catalog_baseline' && (!offer.status || offer.status === 'success' || (offer.sourceType === 'cached' && offer.status === 'cached'));
}

function snapshotCheckedAt(offer: any, fallback?: string): string {
  const date = String(offer.lastCheckedAt || offer.lastUpdated || offer.lastChecked || fallback || '').replace(/ IST$/, ' +0530');
  return Number.isFinite(Date.parse(date)) ? new Date(date).toISOString() : '';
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

const DISCOVERED_CATALOGUE_KEY = 'pricewise:discovered-catalogue:v1';
const DISCOVERED_CATALOGUE_TTL_MS = 24 * 60 * 60 * 1000;

function isFreshTimestamp(value?: string): boolean {
  const ts = Date.parse(value || '');
  return Number.isFinite(ts) && ts <= Date.now() + 60_000 && Date.now() - ts <= DISCOVERED_CATALOGUE_TTL_MS;
}

/** True only when a product satisfies every hard rule for public display/persistence. */
export function isEligiblePublicProduct(product: SearchProduct): boolean {
  if (!product.id || !product.title || !product.brand || !product.quantity) return false;
  if (!isValidProductImageUrl(product.imageUrl)) return false;
  if (!Array.isArray(product.offers) || product.offers.length === 0) return false;
  return product.offers.some((offer) =>
    offer.source === 'live'
    && offer.verificationStatus === 'verified_live'
    && offer.matchClassification === 'verified_match'
    && offer.inStock === true
    && Number.isFinite(offer.price) && offer.price > 0
    && typeof offer.mrp === 'number' && Number.isFinite(offer.mrp) && offer.mrp >= offer.price
    && Boolean(offer.variantDetected)
    && isDirectBeautyProductUrl(offer.url)
    && isFreshTimestamp(offer.updatedAt)
    && hasVerifiedEvidence(offer)
  );
}

function shopifyProductToSearchProduct(item: VerifiedShopifyVariantProduct): SearchProduct {
  return {
    id: item.id,
    title: item.title,
    brand: item.brand,
    category: item.category,
    imageUrl: item.imageUrl,
    lowestPrice: item.price,
    mrp: item.mrp,
    discountPercent: item.discountPercent,
    availableStores: [item.retailer],
    productUrl: item.url,
    source: 'live',
    quantity: item.quantity,
    priceStatus: 'verified_live',
    priceCheckedAt: item.updatedAt,
    offers: [{
      retailer: item.retailer,
      title: item.title,
      price: item.price,
      mrp: item.mrp,
      inStock: item.inStock,
      url: item.url,
      source: 'live',
      evidence: 'retailer_api',
      matchClassification: 'verified_match',
      verificationStatus: 'verified_live',
      variantDetected: item.quantity,
      updatedAt: item.updatedAt,
    }],
  };
}

async function loadDiscoveredCatalogue(env?: Env, origin = 'https://pricewise.local'): Promise<SearchProduct[]> {
  let raw: string | null = null;
  if (env?.CATALOGUE_KV) {
    try { raw = await env.CATALOGUE_KV.get(DISCOVERED_CATALOGUE_KEY); } catch { raw = null; }
  }
  if (!raw) {
    const edgeCache = getEdgeCache();
    if (edgeCache) {
      try {
        const cached = await edgeCache.match(new Request(`${origin}/__edge_cache/catalogue/v1`));
        if (cached?.ok) raw = await cached.text();
      } catch { /* Ignore */ }
    }
  }
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { products?: SearchProduct[] };
    const list = Array.isArray(parsed?.products) ? parsed.products : [];
    // Drop stale (>24h) or out-of-stock products from public catalogue view automatically.
    return list.filter(isEligiblePublicProduct);
  } catch {
    return [];
  }
}

async function saveVerifiedDiscoveredProducts(
  newProducts: SearchProduct[],
  env?: Env,
  origin = 'https://pricewise.local'
): Promise<number> {
  const eligible = newProducts.filter(isEligiblePublicProduct);
  if (!eligible.length) return 0;
  const existing = await loadDiscoveredCatalogue(env, origin);
  const byKey = new Map<string, SearchProduct>();
  for (const prod of [...existing, ...eligible]) {
    const key = searchGroupKey(prod.title, prod.brand, prod.quantity);
    const prior = byKey.get(key);
    if (!prior) {
      byKey.set(key, prod);
    } else {
      const mergedOffers = [...(prior.offers || []), ...(prod.offers || [])];
      const byRetailer = new Map<string, NonNullable<SearchProduct['offers']>[number]>();
      for (const o of mergedOffers) {
        const rKey = o.retailer.toLowerCase();
        const prev = byRetailer.get(rKey);
        if (!prev || Date.parse(o.updatedAt || '') >= Date.parse(prev.updatedAt || '')) byRetailer.set(rKey, o);
      }
      byKey.set(key, {
        ...prior,
        imageUrl: isValidProductImageUrl(prod.imageUrl) ? prod.imageUrl : prior.imageUrl,
        availableStores: [...new Set([...prior.availableStores, ...prod.availableStores])],
        offers: [...byRetailer.values()],
      });
    }
  }
  const persisted = rankSearchProducts([...byKey.values()]).filter(isEligiblePublicProduct).slice(0, 250);
  const payload = JSON.stringify({ updatedAt: new Date().toISOString(), products: persisted });
  if (env?.CATALOGUE_KV) {
    try { await env.CATALOGUE_KV.put(DISCOVERED_CATALOGUE_KEY, payload, { expirationTtl: 86400 }); } catch { /* Ignore */ }
  }
  const edgeCache = getEdgeCache();
  if (edgeCache) {
    try {
      await edgeCache.put(
        new Request(`${origin}/__edge_cache/catalogue/v1`),
        new Response(payload, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' } })
      );
    } catch { /* Ignore */ }
  }
  return persisted.length;
}

async function verifySerpApiCandidateViaScrapingAnt(
  candidate: ShoppingRows[number] & { directUrl: string },
  query: string,
  category: string,
  env: Env
): Promise<SearchProduct | null> {
  if (!env.SCRAPINGANT_KEY) return null;
  const directUrl = candidate.directUrl;
  if (!directUrl || !isDirectBeautyProductUrl(directUrl) || isMultipackOrBundleText(directUrl)) return null;

  // Check if URL belongs to a Shopify D2C store — exact variant JSON is cleanest and fastest!
  const shopifyMatch = directUrl.match(/^https:\/\/([^/]+)\/products\/([a-zA-Z0-9_-]+)/i);
  if (shopifyMatch) {
    const domain = shopifyMatch[1].replace(/^www\./, '').toLowerCase();
    const store = SHOPIFY_D2C_STORES.find((s) => s.domain.replace(/^www\./, '').toLowerCase() === domain);
    if (store) {
      const jsonUrl = `https://${shopifyMatch[1]}/products/${encodeURIComponent(shopifyMatch[2])}.json`;
      const jsonPage = await fetchPdpHtmlViaScrapingAnt(jsonUrl, env.SCRAPINGANT_KEY, false);
      if (jsonPage) {
        const parsed = parseScrapingAntJsonPayload(jsonPage.html, 'application/json');
        const verified = selectExactShopifyVariant(parsed?.product, store, {
          requestedSize: extractSizeText(query) || candidate.variantDetected,
          allowMini: /\b(mini|trial|travel|sample)\b/i.test(query),
          allowCombo: isMultipackOrBundleText(query),
          category,
        });
        if (verified && verified.inStock) return shopifyProductToSearchProduct(verified);
      }
    }
  }

  // Otherwise verify direct retailer PDP HTML JSON-LD via ScrapingAnt.
  const page = await fetchPdpHtmlViaScrapingAnt(directUrl, env.SCRAPINGANT_KEY, false);
  if (!page) return null;
  const meta = extractPublicProductMetadata(page.html, parsePrice);
  const title = meta.title ? decodeHtmlEntities(meta.title) : '';
  const price = meta.price;
  const mrp = meta.mrp && price && meta.mrp >= price ? meta.mrp : null;
  const size = meta.size || extractSizeText(`${title} ${page.finalUrl}`);
  if (!sizesAreCompatible(size, candidate.variantDetected) || !sizesAreCompatible(size, query)) return null;
  if (category === 'makeup' || !coversProductName(candidate.title, [meta.brand, title, size].join(' '))) return null;
  const img = isValidProductImageUrl(meta.imageUrl) ? meta.imageUrl : null;
  const inStock = meta.stockKnown && meta.inStock;
  if (!title || !price || !mrp || !size || typeof inStock !== 'boolean' || !inStock || !img) return null;
  if (!isMultipackOrBundleText(query) && isMultipackOrBundleText(`${title} ${page.finalUrl}`)) return null;
  if (!titleMatchesRequiredType(query, title, category)) return null;

  const merchant = identifyRetailerFromUrl(page.finalUrl);
  if (!merchant || merchant.id === 'tira') return null;
  const retailer = merchant.name || candidate.retailer;
  const brand = meta.brand || brandFromTitle(title);
  const nowIso = new Date().toISOString();
  const discountPercent = mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
  const id = `serpapi-${searchGroupKey(title, brand, size)}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 88);
  return {
    id,
    title,
    brand,
    category,
    imageUrl: img,
    lowestPrice: price,
    mrp,
    discountPercent,
    availableStores: [retailer],
    productUrl: stripTrackingParams(page.finalUrl),
    source: 'live',
    quantity: size,
    priceStatus: 'verified_live',
    priceCheckedAt: nowIso,
    offers: [{
      retailer,
      title,
      price,
      mrp,
      inStock: true,
      url: stripTrackingParams(page.finalUrl),
      source: 'live',
      evidence: 'product_page',
      matchClassification: 'verified_match',
      verificationStatus: 'verified_live',
      variantDetected: size,
      updatedAt: nowIso,
    }],
  };
}

async function loadSnapshotProducts() {
  const catalogUrl = 'https://raw.githubusercontent.com/master2007-star/beauty/main/frontend/public/data/live-prices.json';
  let items: any[] = [];
  let snapshotDate: string | undefined;
  try {
    const response = await fetch(catalogUrl, { signal: AbortSignal.timeout(4500), cf: { cacheTtl: 600, cacheEverything: true } } as any);
    if (response.ok) {
      const data = await response.json() as any;
      items = Object.values(data.products || {});
      snapshotDate = data.updatedAt;
    }
  } catch { /* Keep the live search resilient when the snapshot is unavailable. */ }
  const products = new Map<string, SearchProduct>();
  for (const item of items) {
    const title = String(item.productName || '');
    const brand = brandFromTitle([item.brand, title].join(' '), String(item.brand || ''));
    const identity = Object.hasOwn(snapshotIdentities, item.productId) ? snapshotIdentities[item.productId] : undefined;
    const exact = identity && identity[0] === item.brand && identity[1] === title ? identity : undefined;
    const quantity = String(exact?.[2] || item.quantity || item.variant || extractSizeText(title) || '');
    const rawOffers = Array.isArray(item.offers) ? item.offers : [];
    const searchOffers: NonNullable<SearchProduct['offers']> = rawOffers.flatMap((offer: any) => {
      const price = parsePrice(offer.price);
      if (!price || !isRecordedSnapshot(offer)) return [];
      const url = String(offer.resolvedUrl || offer.purchaseUrl || '');
      const listedTitle = String(offer.productTitle || offer.matchedTitle || offer.title || title);
      const offerSize = extractSizeText(offer.matchedVariant || '') || extractSizeText([offer.quantity, listedTitle, url].join(' ')) || quantity || undefined;
      if (exact && (extractSizeText(offer.matchedVariant || '') !== quantity || isMultipackOrBundleText(offer.matchedVariant || ''))) return [];
      if (!coversProductName(title, [brand, listedTitle].join(' '))) return [];
      return [{
        retailer: String(offer.storeName || offer.storeId || 'Store'),
        title: listedTitle,
        price,
        mrp: parsePrice(offer.originalPrice),
        inStock: offer.inStock === true,
        url,
        source: 'snapshot' as const,
        evidence: 'snapshot' as const,
        matchClassification: 'possible_match' as const,
        verificationStatus: 'snapshot' as const,
        variantDetected: offerSize,
        updatedAt: snapshotCheckedAt(offer, snapshotDate),
      }];
    });
    const id = String(item.productId || item.id || searchGroupKey(title, brand, quantity)).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    products.set(id, {
      id, title, brand, category: item.category || 'beauty',
      imageUrl: exact ? `https://master2007-star.github.io/beauty${exact[3]}` : item.imageUrl || item.image || null, lowestPrice: null, mrp: null,
      discountPercent: 0,
      availableStores: [...new Set(searchOffers.map((offer) => offer.retailer).filter(Boolean))],
      productUrl: searchOffers.find(offer => isDirectBeautyProductUrl(offer.url))?.url || null,
      source: 'snapshot',
      quantity: quantity || undefined,
      offers: searchOffers,
    });
  }

  return products;
}

type ShoppingRows = ShoppingFeed['offers'];
const emptyShopping: ShoppingFeed = { offers: [], photos: [] };
const pendingShopping = new Map<string, Promise<ShoppingFeed>>();

// Bounded, best-effort cross-query index. Reading it never contacts SerpApi.
async function recentShopping(origin: string, env?: Env, additions: ShoppingRows = []): Promise<ShoppingRows> {
  const key = 'shopping-recent-v1';
  const cache = getEdgeCache();
  const request = new Request(origin + '/__edge_cache/' + key);
  const kv = env?.CATALOGUE_KV;
  try {
    const hit = await cache?.match(request);
    const previous: ShoppingRows = hit ? await hit.json() : JSON.parse(await kv?.get(key) || '[]');
    const rows = [...new Map([...previous, ...additions]
      .filter(row => Date.now() - Date.parse(row.updatedAt) < 86400000 && isDirectBeautyProductUrl(row.url) && plausibleQuote(row))
      .map(row => [row.url, row])).values()].sort((a,b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 250);
    if (additions.length) {
      const body = JSON.stringify(rows);
      await Promise.allSettled([kv?.put(key, body, {expirationTtl:86400}),
        cache?.put(request, new Response(body, {headers:{'Cache-Control':'public, max-age=86400'}}))]);
    }
    return rows;
  } catch { return []; }
}

async function shoppingRows(query: string, env: Env, origin: string): Promise<ShoppingFeed> {
  const term = query.trim().toLowerCase().replace(/\s+/g, ' ');
  const key = 'shopping-in-v6-' + (env.SERPAPI_KEY ? 'serp-' : 'serper-') + encodeURIComponent(term);
  const active = pendingShopping.get(key);
  if (active) return active;
  const request = (async () => {
    const cache = getEdgeCache();
    const url = new Request(origin + '/__edge_cache/' + key);
    const kv = key.length < 500 ? env.CATALOGUE_KV : undefined;
    const hit = await cache?.match(url).catch(() => undefined);
    if (hit) return await hit.json() as ShoppingFeed;
    const saved = await kv?.get(key).catch(() => null);
    if (saved) {
      try { return JSON.parse(saved) as ShoppingFeed; } catch { /* Replace malformed cache data. */ }
    }
    const rows = await fetchGoogleShoppingIndia(term, {
      serpApiKey: env.SERPAPI_KEY, serperApiKey: env.SERPER_API_KEY,
    }, 1).catch(() => emptyShopping);
    const ttl = rows.offers.length || rows.photos.length ? 86400 : 3600;
    const body = JSON.stringify(rows);
    await Promise.allSettled([
      rows.offers.length && recentShopping(origin, env, rows.offers),
      kv?.put(key, body, { expirationTtl: ttl }),
      cache?.put(url, new Response(body, { headers: { 'Cache-Control': 'public, max-age=' + ttl } })),
    ]);
    return rows;
  })();
  pendingShopping.set(key, request);
  try { return await request; } finally { pendingShopping.delete(key); }
}

function verificationCandidates(rows: ShoppingRows) {
  const seen = new Set<string>();
  return rows.flatMap(row => {
    const domain = identifyRetailerFromUrl(row.url)?.domain;
    if (!domain || seen.has(domain) || !isDirectBeautyProductUrl(row.url)) return [];
    seen.add(domain);
    return [{ ...row, directUrl: row.url }];
  }).slice(0, 3);
}

function shoppingQuote(offer: ShoppingRows[number]) {
  const quantity = offer.variantDetected || extractSizeText(offer.title);
  return {
    retailer: offer.retailer, title: offer.title, price: offer.price, mrp: offer.mrp,
    inStock: false, url: offer.url, source: 'live' as const,
    matchClassification: 'possible_match' as const,
    verificationStatus: 'cached_live' as const,
    evidence: 'google_shopping' as const,
    updatedAt: offer.updatedAt, variantDetected: quantity,
  };
}

function enrichFromShopping(products: SearchProduct[], rows: ShoppingRows) {
  const bySize = new Map<string, ShoppingRows>();
  for (const row of rows) {
    const key = extractSizeText(row.variantDetected || '');
    if (!key || isMultipackOrBundleText(row.title)) continue;
    const group = bySize.get(key) || [];
    group.push(row);
    bySize.set(key, group);
  }
  for (const product of products) {
    const size = extractSizeText(product.quantity || '');
    if (!product.brand || !size) continue;
    const offers = product.offers ||= [];
    const hosts = new Set(offers.map(o => identifyRetailerFromUrl(o.url)?.domain));
    for (const row of bySize.get(size) || []) {
      const host = identifyRetailerFromUrl(row.url)?.domain;
      if (!host || hosts.has(host)
        || !coversProductName(product.brand, [row.brand, row.title].join(' '))
        || !sameSearchIdentity(product, row.title, product.brand, row.variantDetected)) continue;
      offers.push(shoppingQuote(row));
      hosts.add(host);
    }
    product.availableStores = offers.map(o => o.retailer);
  }
}

async function getSearchProducts(
  rawQuery: string,
  geminiApiKey?: string,
  env?: Env,
  origin = 'https://pricewise.local',
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
) {
  const query = correctBeautyTypos(rawQuery);
  const tokens = normalizeProductText(query).split(' ').filter((token) => token.length > 1);
  const products = await loadSnapshotProducts();
  for (const [id, brand, title, quantity, productUrl, imageUrl] of discoveryIdentities) {
    if (products.has(id)) continue;
    products.set(id, { id, brand, title, quantity, productUrl, imageUrl: imageUrl || null,
      category: detectProductCategory(title), lowestPrice: null, mrp: null, discountPercent: 0,
      availableStores: [], offers: [], source: 'snapshot' });
  }

  // Merge fresh auto-discovered verified products persisted in KV / edge cache.
  const persisted = await loadDiscoveredCatalogue(env, origin);
  for (const item of persisted) {
    products.set(item.id, item);
  }

  const newlyVerified: SearchProduct[] = [];
  if (query) {
    const detectedCategory = detectProductCategory(query);
    const hasApprovedApis = Boolean(env?.SCRAPINGANT_KEY);
    const freeApis = Promise.all([
      fetchOpenBeautyFacts(query).catch(() => []),
      (env?.SERPAPI_KEY || env?.SERPER_API_KEY)
        ? shoppingRows(query, env, origin)
        : Promise.resolve(emptyShopping),
    ]);

    // Run independent sources concurrently. A cold Shopping lookup may
    // include one immersive product call before direct page verification.
    if (env?.SCRAPINGANT_KEY) {
      const [shopifyVerified, pages] = await Promise.all([
        searchOfficialShopifyStores(query, detectedCategory, env.SCRAPINGANT_KEY, {
          maxStores: 8,
          maxProductsPerStore: 3,
          requestedSize: extractSizeText(query),
        }).catch(() => []),
        freeApis.then(([, feed]) => Promise.all(verificationCandidates(feed.offers).map(candidate =>
          verifySerpApiCandidateViaScrapingAnt(candidate, query, detectedCategory, env).catch(() => null)
        ))),
      ]);
      for (const converted of [...shopifyVerified.map(shopifyProductToSearchProduct), ...pages]) {
        if (!converted || !titleMatchesRequiredType(query, converted.title, converted.category)) continue;
        newlyVerified.push(converted);
        const existing = [...products.values()].find(p => sameSearchIdentity(p, converted.title, converted.brand, converted.quantity));
        if (!existing) products.set(converted.id, converted);
        else {
          existing.imageUrl = converted.imageUrl;
          existing.productUrl ||= converted.productUrl;
          existing.source = 'live';
          existing.offers = [...(existing.offers || []), ...(converted.offers || [])];
        }
      }
    }

    // Auto-persist verified live products so they stay on the site for everyone (dropped automatically when stale or OOS).
    if (newlyVerified.length > 0) {
      const savePromise = saveVerifiedDiscoveredProducts(newlyVerified, env, origin);
      if (ctx?.waitUntil) ctx.waitUntil(savePromise);
      else await savePromise;
    }

    // Only run legacy direct/snippet discovery when approved APIs are not configured.
    // This keeps existing mocked tests intact while ensuring approved-API-only production traffic.
    if (!hasApprovedApis) {
      const discovery = Promise.all([
        discoverUniversalRetailerOffers(query, detectedCategory, { allowMultiplePerDomain: true }).catch(() => ({
          offers: [] as RetailerCompareResult[],
          statuses: [] as RetailerStatusEntry[],
        })),
        geminiApiKey
          ? fetchGeminiLiveSearch(query, detectedCategory, geminiApiKey).catch(() => [])
          : Promise.resolve([] as SearchProduct[]),
      ]);

      const snippetQueries = [
        `${query} site:myntra.com`,
        `${query} site:flipkart.com`,
        `${query} site:amazon.in`,
        `${query} site:nykaa.com OR site:tirabeauty.com OR site:purplle.com`,
      ];
      const snippets = Promise.all(snippetQueries.map((sq) => fetchWebSnippets(sq).catch(() => [])));

      const readSearch = async (response: Response) => response.ok
        ? { payload: await response.json(), updatedAt: observedAt(response) } : null;
      const [tira, nykaa, purplle] = await Promise.all([
        fetchRetailer(`https://www.tirabeauty.com/ext/search/application/api/v1.0/products?q=${encodeURIComponent(query)}&page_size=24`, { headers: { ...COMMON_BROWSER_HEADERS, Accept: 'application/json', Origin: 'https://www.tirabeauty.com', Referer: 'https://www.tirabeauty.com/' }, signal: AbortSignal.timeout(4500) }).then(readSearch).catch(() => null),
        fetchRetailer(`https://www.nykaa.com/app-api/index.php/products/search?q=${encodeURIComponent(query)}&page=1`, { headers: { ...COMMON_BROWSER_HEADERS, Origin: 'https://www.nykaa.com', Referer: 'https://www.nykaa.com/' }, signal: AbortSignal.timeout(4500) }).then(readSearch).catch(() => null),
        fetchRetailer(`https://www.purplle.com/api/v1/search?query=${encodeURIComponent(query)}`, { headers: COMMON_BROWSER_HEADERS, signal: AbortSignal.timeout(4500) }).then(readSearch).catch(() => null),
      ]);
    const live = ([['Tira Beauty', tira], ['Nykaa', nykaa], ['Purplle', purplle]] as const).flatMap(([store, response]) =>
      response ? collectRetailerSearchItems(response.payload).map(item => ({ store, item, updatedAt: response.updatedAt })) : []
    );
    for (const entry of live) {
      const item = entry.item;
      const title = decodeHtmlEntities(fullProductTitle(item));
      if (!title || !titleMatchesRequiredType(query, title, item.category || '')) continue;
      const brand = brandFromTitle(title, String(item.brand?.name || item.brand || ''));
      const text = normalizeProductText(`${brand} ${title}`);
      if (tokens.length && tokens.filter((token) => text.includes(token)).length / tokens.length < 0.35) continue;
      const isTira = entry.store === 'Tira Beauty';
      const isPurplle = entry.store === 'Purplle';
      const stock = isTira ? item.sellable ?? item.is_in_stock
        : isPurplle ? item.in_stock ?? item.is_in_stock : item.is_saleable ?? item.in_stock;
      const inStock = stock === true;
      const price = isTira ? tiraSellingPrice(item) : parsePrice(item.final_price || item.offer_price || item.discounted_price || item.special_price || item.price);
      const mrp = isTira ? parsePrice(item.price?.marked?.min ?? item.price?.marked?.max ?? item.price?.marked) : parsePrice(item.mrp);
      const imageUrl = item.medias?.[0]?.url || item.images?.[0] || item.imageUrl || item.image_url || item.media?.[0]?.url || null;
      const productUrl = isTira
        ? (item.slug ? `https://www.tirabeauty.com/product/${item.slug}` : `https://www.tirabeauty.com/search?q=${encodeURIComponent(query)}`)
        : isPurplle
          ? ((item.slug || item.url_key) ? `https://www.purplle.com/product/${item.slug || item.url_key}` : `https://www.purplle.com/search?q=${encodeURIComponent(query)}`)
          : (item.slug ? `https://www.nykaa.com/${String(item.slug).replace(/^\//, '')}` : item.id ? `https://www.nykaa.com/p/${item.id}` : `https://www.nykaa.com/search/result/?q=${encodeURIComponent(query)}`);
      const quantity = extractSizeText(`${title} ${item.quantity || item.size || item.variant || ''} ${productUrl}`);
      const evidence = 'retailer_api' as const;
      const source = 'live' as const;
      const brandKnown = Boolean(item.brand?.name || (typeof item.brand === 'string' && item.brand.trim()) || KNOWN_BEAUTY_BRANDS.includes(brand));
      const verified = brandKnown && Boolean(quantity) && detectProductCategory(title) !== 'makeup'
        && hasVerifiedEvidence({ source, evidence, url: productUrl, stockKnown: typeof stock === 'boolean', updatedAt: entry.updatedAt });
      const offer = price && isDirectBeautyProductUrl(productUrl) ? {
        retailer: entry.store,
        title,
        price,
        mrp,
        inStock,
        url: productUrl,
        source,
        evidence,
        matchClassification: verified ? 'verified_match' as const : 'possible_match' as const,
        verificationStatus: verified ? 'verified_live' as const : 'cached_live' as const,
        updatedAt: entry.updatedAt,
        variantDetected: quantity,
      } : null;
      const groupKey = searchGroupKey(title, brand, quantity);
      const existing = [...products.values()].find(p => sameSearchIdentity(p, title, brand, quantity));
      const mergedOffers = [...(existing?.offers || []), ...(offer ? [offer] : [])];
      const mergedStores = [...new Set([...(existing?.availableStores || []), ...(offer ? [entry.store] : [])])];
      const id = existing?.id || `live-${groupKey}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 80);
      products.set(id, {
        id,
        title: existing?.title || title,
        brand: existing?.brand || brand,
        category: existing?.category || detectProductCategory(`${brand} ${title}`),
        imageUrl: imageUrl || existing?.imageUrl || null,
        lowestPrice: null,
        mrp: null,
        discountPercent: 0,
        availableStores: mergedStores,
        productUrl: existing?.productUrl || (isDirectBeautyProductUrl(productUrl) ? productUrl : null),
        source: 'live',
        quantity: existing?.quantity || quantity,
        offers: mergedOffers,
      });
    }

    const [universalDiscovery, geminiProducts] = await discovery;

    for (const gp of geminiProducts) {
      const cleanTitle = gp.title.trim();
      if (!cleanTitle || !titleMatchesRequiredType(query, cleanTitle, gp.category || '')) continue;
      const brand = brandFromTitle(cleanTitle, gp.brand);
      const quantity = gp.quantity || extractSizeText(cleanTitle);
      const existing = [...products.values()].find(p => sameSearchIdentity(p, cleanTitle, brand, quantity));
      const mergedStores = [...new Set([...(existing?.availableStores || []), ...gp.availableStores])];
      products.set(existing?.id || gp.id, {
        id: existing?.id || gp.id,
        title: existing?.title || cleanTitle,
        brand: existing?.brand || brand,
        category: existing?.category || gp.category || detectedCategory,
        imageUrl: existing?.imageUrl || gp.imageUrl || null,
        lowestPrice: null,
        mrp: null,
        discountPercent: 0,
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
      const classification = classifyCompareOffer(query, { ...offer, brand, variantDetected: quantity }, {});
      if (classification === 'incompatible_mismatch') continue;
      const verified = classification === 'verified_match' && Boolean(quantity) && hasVerifiedEvidence(offer);
      const searchOffer = {
        retailer: offer.retailer,
        title: cleanTitle,
        price: offer.price,
        mrp: offer.mrp,
        inStock: offer.inStock,
        url: offer.url,
        source: offer.source,
        matchClassification: classification,
        verificationStatus: verified ? 'verified_live' as const : 'cached_live' as const,
        evidence: offer.evidence,
        updatedAt: offer.updatedAt,
        variantDetected: quantity,
      };
      const existing = [...products.values()].find(p => sameSearchIdentity(p, cleanTitle, brand, quantity));
      const id = `web-${searchGroupKey(cleanTitle, brand, quantity)}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 80);
      const mergedOffers = [...(existing?.offers || []), searchOffer];
      const mergedStores = [...new Set([...(existing?.availableStores || []), offer.retailer])];
      products.set(existing?.id || id, {
        id: existing?.id || id,
        title: existing?.title || cleanTitle,
        brand: existing?.brand || brand,
        category: existing?.category || detectedCategory,
        imageUrl: isValidProductImageUrl(existing?.imageUrl) ? existing!.imageUrl : offer.imageUrl || null,
        lowestPrice: null,
        mrp: null,
        discountPercent: 0,
        availableStores: mergedStores,
        productUrl: existing?.productUrl || offer.url,
        source: existing?.source || 'snapshot',
        quantity: existing?.quantity || quantity,
        offers: mergedOffers,
      });
    }
    // Public search snippets can establish product breadth even when a retailer
    // page does not expose a price. These rows carry no invented price/offer.
    const snippetBatches = await snippets;
    for (const snippet of snippetBatches.flat()) {
      const merchant = identifyRetailerFromUrl(snippet.url);
      if (!merchant || !isDirectBeautyProductUrl(snippet.url)) continue;
      const cleanTitle = decodeHtmlEntities(snippet.title.replace(/[\-–|]\s*(Myntra|Flipkart|Amazon\.in|Nykaa|Tira|Purplle).*$/i, '').replace(/^Buy\s+/i, '').trim());
      if (!cleanTitle || !titleMatchesRequiredType(query, cleanTitle, detectedCategory)) continue;
      const brand = brandFromTitle(cleanTitle);
      const quantity = extractSizeText(`${cleanTitle} ${snippet.url}`);
      const existing = [...products.values()].find(p => sameSearchIdentity(p, cleanTitle, brand, quantity));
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
    const [catalogueProducts, { offers: shoppingOffers, photos }] = await freeApis;
    for (const cp of catalogueProducts) {
      if (!titleMatchesRequiredType(query, cp.title, '')) continue;
      const quantity = cp.quantity ? extractSizeText(cp.quantity) || cp.quantity : undefined;
      const existing = [...products.values()].find(p => sameSearchIdentity(p, cp.title, cp.brand, quantity));
      if (existing) {
        if (!isValidProductImageUrl(existing.imageUrl)) existing.imageUrl = cp.imageUrl;
        continue;
      }
      products.set(cp.id, {
        id: cp.id, title: cp.title, brand: cp.brand,
        category: detectProductCategory(`${cp.brand} ${cp.title}`),
        imageUrl: cp.imageUrl, lowestPrice: null, mrp: null, discountPercent: 0,
        availableStores: [], productUrl: null, source: 'snapshot',
        quantity, offers: [], catalogueSource: 'open_beauty_facts',
      });
    }
    for (const photo of photos) {
      const { title, quantity, imageUrl } = photo;
      const brand = brandFromTitle(title, photo.brand);
      if (!photo.brand && !KNOWN_BEAUTY_BRANDS.includes(brand)) continue;
      if (!titleMatchesRequiredType(query, title)) continue;
      const existing = [...products.values()].find(p => sameSearchIdentity(p, title, brand, quantity));
      if (existing) {
        if (!isValidProductImageUrl(existing.imageUrl)) existing.imageUrl = imageUrl;
        continue;
      }
      const id = 'photo-' + searchGroupKey(title, brand, quantity).replace(/[^a-z0-9]+/g, '-');
      products.set(id, {
        id, title, brand, quantity, imageUrl, category: detectProductCategory(title),
        lowestPrice: null, mrp: null, discountPercent: 0, availableStores: [],
        productUrl: null, source: 'snapshot', offers: [], catalogueSource: 'google_shopping',
      });
    }
    for (const offer of shoppingOffers) {
      if (!titleMatchesRequiredType(query, offer.title, '') || !isDirectBeautyProductUrl(offer.url)) continue;
      const brand = brandFromTitle(offer.title, offer.brand || '');
      const quantity = offer.variantDetected || extractSizeText(offer.title);
      const existing = [...products.values()].find(p => sameSearchIdentity(p, offer.title, brand, quantity));
      const searchOffer = shoppingQuote(offer);
      const id = existing?.id || `shopping-${searchGroupKey(offer.title, brand, quantity)}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 80);
      products.set(id, {
        id,
        title: existing?.title || offer.title,
        brand: existing?.brand || brand,
        category: existing?.category || detectProductCategory(`${brand} ${offer.title}`),
        imageUrl: isValidProductImageUrl(existing?.imageUrl) ? existing!.imageUrl : offer.imageUrl || null,
        lowestPrice: null, mrp: null, discountPercent: 0,
        availableStores: [...new Set([...(existing?.availableStores || []), offer.retailer])],
        productUrl: existing?.productUrl || (isDirectBeautyProductUrl(offer.url) ? offer.url : null),
        source: 'live',
        quantity: existing?.quantity || quantity,
        offers: [...(existing?.offers || []), searchOffer],
        catalogueSource: existing?.catalogueSource,
      });
    }
  }
  const all = [...products.values()].filter(p => isValidProductImageUrl(p.imageUrl));
  enrichFromShopping(all, await recentShopping(origin, env));
  const matches = rankSearchProducts(all, query).slice(0, 60);
  const category = detectProductCategory(query);
  const related = all.filter(p => p.category === category);
  const suggestions = matches.length ? [] : rankSearchProducts(related.length ? related : all).slice(0, 6);
  return { products: matches, suggestions };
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
  return foldProductText(decodeHtmlEntities(value)).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

const KNOWN_BEAUTY_BRANDS = [
  'Dot & Key', 'Minimalist', 'The Derma Co', 'Mamaearth', 'Plum', 'Cetaphil', 'Aqualogica',
  'Foxtale', 'Pilgrim', 'WOW', 'WOW Skin Science', 'Lakmé', 'Maybelline', "L'Oreal", 'Neutrogena', 'La Shield',
  'Fixderma', 'WishCare', 'Deconstruct', 'Conscious Chemist', 'Kay Beauty', 'Swiss Beauty',
  'COSRX', 'Laneige', 'Simple', 'Sebamed', 'Forest Essentials', 'Kama Ayurveda', 'Clinique',
  'MAC', 'Charlotte Tilbury', 'Rare Beauty', 'Huda Beauty', 'Hyphen', 'Be Bodywise', 'Bare Anatomy',
  'Bella Vita', 'Chemist at Play', 'Love Beauty & Planet',
  'Beauty of Joseon', "Dr. Sheth's", 'Eclipse Solaire', 'La Roche-Posay', "Re'equil", 'Reequil', 'UV Doux',
  'Bioré',
];

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value || '');
  } catch {
    return value || '';
  }
}

export function extractSizeText(value: string): string | undefined {
  const text = safeDecodeURIComponent(value || '');
  const regex = /\b(\d+(?:\.\d+)?)\s*(ml|g|gm|grams?)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const before = text.slice(0, match.index);
    if (/\b(PA|SPF)\s*$/i.test(before)) continue;
    const unit = match[2].toLowerCase().startsWith('g') ? 'g' : 'ml';
    return `${match[1]} ${unit}`;
  }
  return undefined;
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
  return Math.abs(left.amount - right.amount) / Math.max(left.amount, right.amount) <= 0.00001;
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
  if (/\bconditioner\b/.test(text)) return 'conditioner';
  if (/\b(perfume|fragrance|eau de parfum|edp|edt|cologne)\b/.test(text)) return 'perfume';
  if (/\blip balm\b/.test(text)) return 'lip balm';
  if (/\bbody wash\b/.test(text)) return 'body wash';
  if (/\bbody lotion\b/.test(text)) return 'body lotion';
  if (/\bserum\b/.test(text)) return 'serum';
  if (/\btoner\b/.test(text)) return 'toner';
  return null;
}

export function titleMatchesRequiredType(query: string, title: string, category = ''): boolean {
  const required = requiredProductType(query);
  if (!required) return true;
  const text = normalizeProductText(`${title} ${category}`);
  if (required === 'sunscreen') return /\b(sunscreen|spf|sun protection|uv protection)\b/.test(text)
    && (!/\b(lip balm|foundation|lipstick)\b/.test(text) || /\b(lip balm|foundation|lipstick)\b/.test(normalizeProductText(query)));
  if (required === 'cleanser') return /\b(cleanser|face wash)\b/.test(text);
  if (required === 'moisturiser') return /\b(moisturiser|moisturizer|cream|lotion)\b/.test(text);
  if (required === 'perfume') return /\b(perfume|fragrance|eau de parfum|eau de toilette|edp|edt|cologne|mist|attar)\b/.test(text);
  return text.includes(required);
}

export function brandFromTitle(title: string, fallback = ''): string {
  const text = normalizeProductText(title);
  const known = KNOWN_BEAUTY_BRANDS.find(brand => (' ' + text + ' ').includes(' ' + normalizeProductText(brand) + ' '));
  if (known) return known;
  const cleanFallback = fallback.trim();
  if (cleanFallback && !requiredProductType(cleanFallback)) return cleanFallback;
  const words = decodeHtmlEntities(title).replace(/^(?:buy|shop)\s+/i, '').split(/\s+/).filter(Boolean);
  return words[0] || 'Beauty';
}

function brandTokens(brand: string): string[] {
  return normalizeProductText(brand).split(' ').filter((token) => token.length > 1 && token !== 'the');
}

export function classifyCompareOffer(
  query: string,
  offer: RetailerCompareResult,
  target: { brand?: string; variant?: string } = {}
): 'verified_match' | 'possible_match' | 'incompatible_mismatch' {
  const titleText = normalizeProductText([offer.brand, offer.title, offer.url].join(' '));
  if (!titleMatchesRequiredType(query, offer.title || '', offer.category || '')) return 'incompatible_mismatch';
  const isCombo = /\b(combo|duo|trio|pack of \d|set of \d|twin pack)\b/.test(titleText);
  const wantsCombo = /\b(combo|duo|trio|pack of \d|set of \d|twin pack)\b/.test(normalizeProductText(query));
  if (isCombo && !wantsCombo) return 'incompatible_mismatch';

  const offerSize = sizeParts(offer.variantDetected || extractSizeText(`${offer.title} ${offer.url}`));
  const targetSize = sizeParts(target.variant) || sizeParts(query);
  if (isMultipackOrBundleText([offer.title, offer.variantDetected].join(' ')) && !wantsCombo) return 'incompatible_mismatch';
  if (!sizesAreCompatible(query, offer.variantDetected)) return 'incompatible_mismatch';
  const unknownShoppingSize = !offerSize && offer.evidence === 'google_shopping';
  if (targetSize && !unknownShoppingSize && (!offerSize || !sizesAreCompatible(target.variant || query, offer.title))) return 'incompatible_mismatch';
  if (target.variant && !sizeParts(target.variant) && !/^standard$/i.test(target.variant) && !coversProductName(target.variant, [offer.title, offer.variantDetected].join(' '))) return 'incompatible_mismatch';
  if (targetSize && offerSize && (targetSize.amount !== offerSize.amount || targetSize.unit !== offerSize.unit)) return 'incompatible_mismatch';

  const queryBrand = KNOWN_BEAUTY_BRANDS.find(b => normalizeProductText(query).includes(normalizeProductText(b)));
  const targetBrand = target.brand || queryBrand || '';
  if (targetBrand) {
    const tokens = brandTokens(targetBrand);
    const hasBrand = tokens.length > 0 && tokens.every((token) => titleText.includes(token));
    if (!hasBrand) return 'incompatible_mismatch';
  }

  const productType = requiredProductType(query);
  const listed = [offer.brand, offer.title, offer.variantDetected].join(' ');
  if (detectProductCategory(query) === 'makeup' && targetSize
      && !coversProductName(offer.title, [targetBrand, query, target.variant].join(' '))) return 'incompatible_mismatch';
  const requested = unknownShoppingSize ? query.replace(/\b\d+(?:\.\d+)?\s*(?:gm?|ml|kg|l)\b/gi, '') : query;
  const fullIdentity = coversProductName(requested, listed);
  if (!fullIdentity && (offer.source === 'snapshot' || offer.evidence === 'google_shopping' || offer.evidence === 'retailer_api' || offer.evidence === 'product_page')) return 'incompatible_mismatch';
  if (!targetBrand || !targetSize || !offerSize || !fullIdentity) return 'possible_match';
  if (productType === 'sunscreen' && offerSize && offerSize.amount < 10) return 'possible_match';
  if (!isDirectBeautyProductUrl(offer.url || offer.productUrl || '')) return 'possible_match';
  if (detectProductCategory(`${query} ${offer.title}`) === 'makeup' && !(offer.evidence === 'retailer_api' && Boolean(offer.variantDetected))) return 'possible_match';
  if (offer.evidence === 'snapshot' || offer.source === 'snapshot') return 'possible_match';
  if (offer.evidence === 'search_snippet' || offer.evidence === 'gemini_grounding' || offer.evidence === 'google_shopping') return 'possible_match';
  return 'verified_match';
}

function sameSearchIdentity(product: SearchProduct, title: string, brand: string, quantity?: string): boolean {
  const brandKey = normalizeProductText(brand);
  if (normalizeProductText(product.brand) !== brandKey || !sizesAreCompatible(product.quantity, quantity)) return false;
  if (Boolean(product.quantity) !== Boolean(quantity)) return false;
  if (!sizeParts(quantity) && normalizeProductText(product.quantity || '') !== normalizeProductText(quantity || '')) return false;
  const name = (value: string) => normalizeProductText(value).replace(brandKey, '').replace(/\b\d+(?:\.\d+)? (?:ml|g|gm)\b|\bpa\b/g, '').replace(/\s+/g, ' ').trim();
  // Keep shade names and numbers in order. For skincare, sellers often
  // move the SPF or the product type to the front of the title.
  if (detectProductCategory(product.title + ' ' + title) === 'makeup') return name(product.title) === name(title);
  const canonical = (value: string) => name(value).replace(/\bspf (\d+)/g, 'spf$1').split(' ')
    .filter(word => !['buy','online','india','in','with','for','the','and'].includes(word)).sort().join(' ');
  return canonical(product.title) === canonical(title);
}

function searchGroupKey(title: string, brand: string, quantity?: string): string {
  const size = extractSizeText(`${title} ${quantity || ''}`) || 'standard';
  return `${normalizeProductText(brand)}|${normalizeProductText(title)}|${size}`;
}

function qualifiesForShelf(product: SearchProduct): boolean {
  if (!isValidProductImageUrl(product.imageUrl)) return false;
  const domains = (product.offers || []).filter(o => plausibleQuote(o) && isDirectBeautyProductUrl(o.url))
    .map(o => identifyRetailerFromUrl(o.url)?.domain);
  return new Set(domains.filter(Boolean)).size >= 3;
}

/** Prefer complete comparisons, then verified prices and relevance within each group. */
export function rankSearchProducts(products: SearchProduct[], query = ''): SearchProduct[] {
  const correctedQuery = correctBeautyTypos(query);
  const normalizedQuery = normalizeProductText(correctedQuery);
  const tokens = normalizedQuery.split(' ').filter((token) => token.length > 1);
  const unique: SearchProduct[] = [];
  const qualifiers = tokens.filter(t => !requiredProductType(t) && !['with','for','and','the'].includes(t));
  const wantedBrand = KNOWN_BEAUTY_BRANDS.find(b => (' ' + normalizedQuery + ' ').includes(' ' + normalizeProductText(b) + ' '));
  for (const candidate of products) {
    const title = decodeHtmlEntities(String(candidate.title || '')).replace(/^(?:buy|shop)\s+/i, '').split(/\s+-\s+(?:price in india|amazon\b)/i)[0].trim();
    if (!title) continue;
    if (candidate.productUrl && !isDirectBeautyProductUrl(candidate.productUrl)) continue;
    const candidateText = normalizeProductText(`${candidate.brand} ${title}`);
    if (extractSizeText(query) && (!sizeParts(candidate.quantity) || !sizesAreCompatible(query, candidate.quantity))) continue;
    if (qualifiers.length && !qualifiers.some(t => candidateText.includes(t))) continue;
    if (candidate.quantity && !sizesAreCompatible(candidate.quantity, title)) continue;
    if (tokens.length && !titleMatchesRequiredType(correctedQuery, title, candidate.category || '')) continue;

    if (wantedBrand && normalizeProductText(candidate.brand) !== normalizeProductText(wantedBrand)) continue;
    const duplicateIndex = unique.findIndex(item => sameSearchIdentity(item, title, candidate.brand, candidate.quantity));
    if (duplicateIndex < 0) {
      unique.push({ ...candidate, title, availableStores: [...new Set(candidate.availableStores || [])] });
      continue;
    }
    const current = unique[duplicateIndex];
    unique[duplicateIndex] = {
      ...current,
      title: /…|\.{3}/.test(current.title) && !/…|\.{3}/.test(title) ? title : current.title,
      brand: current.brand || candidate.brand,
      imageUrl: isValidProductImageUrl(current.imageUrl) ? current.imageUrl : candidate.imageUrl,
      productUrl: current.productUrl || candidate.productUrl,
      availableStores: [...new Set([...current.availableStores, ...candidate.availableStores])],
      quantity: current.quantity || candidate.quantity,
      offers: [...(current.offers || []), ...(candidate.offers || [])],
    };
  }
  for (const product of unique) {
    product.offers = plausibleQuotes((product.offers || []).filter(o => isDirectBeautyProductUrl(o.url)
      && (!sizeParts(product.quantity) || sizeParts(o.variantDetected))
      && sizesAreCompatible(product.quantity, o.variantDetected) && sizesAreCompatible(product.quantity, o.title)
      && coversProductName(product.title, [product.brand, o.title, o.variantDetected].join(' '))), o => o.retailer);
    const eligible = (product.offers || []).filter(offer =>
      offer.matchClassification === 'verified_match' && offer.verificationStatus === 'verified_live'
      && sizeParts(product.quantity) && sizeParts(offer.variantDetected)
      && sizesAreCompatible(product.quantity, offer.variantDetected) && hasVerifiedEvidence(offer)
    );
    const apiUrls = apiListings(eligible);
    product.offers = (product.offers || []).filter(offer => offer.evidence === 'retailer_api'
      || !isDirectBeautyProductUrl(offer.url) || !apiUrls.has(listingKey(offer.url)));
    const byRetailer = new Map<string, NonNullable<SearchProduct['offers']>[number]>();
    for (const row of product.offers) {
      const merchant = identifyRetailerFromUrl(row.url)?.domain || row.retailer;
      const prior = byRetailer.get(merchant);
      if (!prior || eligible.includes(row) || (!eligible.includes(prior) && row.source === 'live')) byRetailer.set(merchant, row);
    }
    product.offers = [...byRetailer.values()];
    product.qualifies = qualifiesForShelf(product);
    product.availableStores = product.offers.map(row => row.retailer);
    const best = product.offers.filter(o => eligible.includes(o) && o.inStock).sort((a, b) => a.price - b.price)[0];
    for (const row of product.offers) {
      if (row.verificationStatus === 'verified_live' && !eligible.includes(row)) {
        row.verificationStatus = 'cached_live';
        row.matchClassification = 'possible_match';
      }
    }
    const dated = product.offers.filter(o => Number.isFinite(Date.parse(o.updatedAt || '')) && (o.source === 'snapshot' || o.evidence === 'retailer_api' || o.evidence === 'product_page' || o.evidence === 'google_shopping'));
    const display = best || dated.sort((a,b) => a.price - b.price)[0];
    product.priceStatus = best ? 'verified_live' : display?.source === 'snapshot' ? 'snapshot' : display ? 'cached' : 'pending';
    product.priceCheckedAt = display?.updatedAt;
    product.lowestPrice = display?.price ?? null;
    product.mrp = best?.mrp && best.mrp >= best.price ? best.mrp : null;
    product.discountPercent = best && product.mrp && product.mrp > best.price ? Math.round((product.mrp - best.price) / product.mrp * 100) : 0;
    if (best) product.productUrl = best.url;
  }
  const relevanceScore = (p: SearchProduct) => {
    if (!tokens.length) return 0;
    const text = normalizeProductText(`${p.brand} ${p.title}`);
    const titleNorm = normalizeProductText(p.title);
    const exactPhrase = normalizedQuery.length >= 4 && (text.includes(normalizedQuery) || titleNorm.includes(normalizedQuery)) ? 3 : 0;
    const matched = tokens.filter((t) => text.includes(t)).length / tokens.length;
    return exactPhrase + matched;
  };
  return unique.filter(p => !/…|\.{3}/.test(p.title)).sort((a, b) =>
    Number(b.qualifies) - Number(a.qualifies)
    || Number(b.priceStatus === 'verified_live') - Number(a.priceStatus === 'verified_live')
    || (relevanceScore(b) - relevanceScore(a))
    || Number(Boolean(b.lowestPrice)) - Number(Boolean(a.lowestPrice))
    || Number(isValidProductImageUrl(b.imageUrl)) - Number(isValidProductImageUrl(a.imageUrl))
    || b.availableStores.length - a.availableStores.length
    || (a.lowestPrice || Number.MAX_SAFE_INTEGER) - (b.lowestPrice || Number.MAX_SAFE_INTEGER)
  );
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
  const match = str.match(/^(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2})*,\d{3}(?:\.\d+)?|\d+(?:\.\d+)?)\s*(k|thousand|lakh|lac)?$/i);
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
export function extractPricesFromText(text: string): { price: number | null; mrp: number | null } {
  let mrp: number | null = null;
  let price: number | null = null;

  const mrpMatch = text.match(/(?:m\.?r\.?p\.?|original price|was|list price|retail price)[\s:₹rs\.]*([\d,]+)/i);
  if (mrpMatch) {
    mrp = parsePrice(mrpMatch[1]);
  }

  const sellingMatch = text.match(/(?:selling price|offer price|now|buy at|only)[\s:₹rs\.]*([\d,]+)/i);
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
  if (!price && !mrp && uniqueValues.length > 0) {
    price = uniqueValues[0];
  }
  if (price && !mrp && uniqueValues.length >= 2 && /\b(off|discount|save)\b/i.test(text)) {
    const sellingPrice = price;
    const higher = uniqueValues.filter((value) => value > sellingPrice).sort((a, b) => b - a)[0];
    if (higher) mrp = higher;
  }
  if (price && mrp && mrp < price) {
    return { price: null, mrp };
  }

  return { price, mrp };
}

/**
 * Multi-layer web search snippet extraction: DuckDuckGo -> Yahoo Search -> Bing RSS
 */
async function fetchWebSnippets(
  query: string
): Promise<Array<{ url: string; title: string; snippet: string }>> {
  const deadline = AbortSignal.timeout(4500);
  const results: Array<{ url: string; title: string; snippet: string }> = [];

  // 1. DuckDuckGo HTML with 4.5s timeout
  try {
    const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const resp = await fetch(ddgUrl, {
      headers: COMMON_BROWSER_HEADERS,
      signal: deadline,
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
  if (results.length === 0 && !deadline.aborted) {
    try {
      const yahooUrl = `https://search.yahoo.com/search?p=${encodeURIComponent(query)}`;
      const resp = await fetch(yahooUrl, {
        headers: COMMON_BROWSER_HEADERS,
        signal: deadline,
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
  if (results.length === 0 && !deadline.aborted) {
    try {
      const bingRss = `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss`;
      const resp = await fetch(bingRss, {
        headers: COMMON_BROWSER_HEADERS,
        signal: deadline,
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
    const tokens = normalizeProductText(query)
      .split(/\s+/)
      .filter((t) => t.length > 1);
    if (tokens.length === 0) return [];

    const requestedId = productId.trim().toLowerCase();
    let bestProduct: any = requestedId
      ? products.find((prod) => String(prod.productId || prod.id || '').toLowerCase() === requestedId) || null
      : null;
    let bestScore = 0;

    const queryBrand = KNOWN_BEAUTY_BRANDS.find((brand) => normalizeProductText(query).includes(normalizeProductText(brand)));
    const queryBrandNorm = queryBrand ? normalizeProductText(queryBrand) : '';

    for (const prod of bestProduct ? [] : products) {
      const hay = normalizeProductText([prod.brand, prod.productName].join(' '));
      if (queryBrandNorm && !normalizeProductText(hay).includes(queryBrandNorm)) continue;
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
      if (!price || !isRecordedSnapshot(offer)) continue;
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
      const directUrl = offer.resolvedUrl || offer.purchaseUrl || '';

      out.push({
        retailer,
        title: offer.productTitle || offer.matchedTitle || offer.title || cleanTitle,
        productTitle: offer.productTitle || offer.matchedTitle || offer.title || cleanTitle,
        imageUrl: offer.imageUrl || bestProduct.imageUrl || null,
        price,
        mrp,
        discountPercent,
        url: directUrl,
        productUrl: directUrl,
        inStock: offer.inStock === true,
        source: 'snapshot',
        verificationStatus: 'snapshot',
        evidence: 'snapshot',
        brand: bestProduct.brand || undefined,
        variantDetected: offer.matchedVariant || offer.quantity || extractSizeText([offer.productTitle, cleanTitle, directUrl].join(' ')) || bestProduct.quantity || bestProduct.variant,
        updatedAt: snapshotCheckedAt(offer, data.updatedAt),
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
  const searchLinks = new Map<string, { retailer: string; url: string }>();
  const compatible: RetailerCompareResult[] = [];
  const byRetailer = new Map<string, RetailerCompareResult>();
  const apiUrls = apiListings(results.filter(offer => classifyCompareOffer(query, offer, target) === 'verified_match'));
  for (const candidate of results) {
    const price = parsePrice(candidate.price);
    if (!candidate.retailer?.trim() || !price) continue;
    const mrp = parsePrice(candidate.mrp);
    const url = candidate.url || candidate.productUrl || '';
    const direct = isDirectBeautyProductUrl(url);
    if (!direct && url.startsWith('https://')) {
      const merchant = identifyRetailerFromUrl(url);
      if (merchant && KNOWN_INDIAN_RETAILERS[merchant.domain] && /[?&](?:q|query|k)=/i.test(url)) {
        const parsed = new URL(url);
        if (!parsed.username && !parsed.password) searchLinks.set(merchant.id, { retailer: merchant.name, url });
      }
    }
    if (!direct || !plausibleQuote({ ...candidate, price, mrp })) continue;
    if (candidate.evidence !== 'retailer_api' && direct && apiUrls.has(listingKey(url))) continue;
    const variantDetected = candidate.variantDetected || extractSizeText(`${candidate.title} ${url}`);
    const matchClassification = classifyCompareOffer(query, { ...candidate, url, variantDetected }, target);
    if (matchClassification === 'incompatible_mismatch' || candidate.evidence === 'gemini_grounding') continue;
    const verified = matchClassification === 'verified_match' && typeof candidate.inStock === 'boolean' && hasVerifiedEvidence({ ...candidate, url });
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
      verified,
      verificationStatus: verified ? 'verified_live' : candidate.source === 'snapshot' ? 'snapshot' : 'cached_live',
      totalCost: candidate.totalCost ?? price,
    };
    compatible.push(normalized);
  }
  // Broad comparisons have no selected size. Retain compatible retailer
  // suggestions across titles, without allowing them into bestPrice.
  const comparable = compatible;
  for (const normalized of plausibleQuotes(comparable, o => o.retailer)) {
    const key = identifyRetailerFromUrl(normalized.url)?.domain || normalized.retailer.toLowerCase().replace(/[^a-z0-9]/g, '');
    const previous = byRetailer.get(key);
    const score = (offer: RetailerCompareResult) =>
      (offer.verified ? 8 : 0) + (offer.matchClassification === 'verified_match' ? 4 : 0)
      + (offer.inStock ? 2 : 0) + (offer.source === 'live' ? 1 : 0);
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
  const verifiedInStock = normalized.filter(offer => offer.verified && offer.inStock);
  const bestPrice = verifiedInStock.length ? Math.min(...verifiedInStock.map(o => o.price)) : null;
  const highestPrice = verifiedInStock.length ? Math.max(...verifiedInStock.map((offer) => offer.price)) : null;
  return { results: normalized, searchLinks: [...searchLinks.values()], bestPrice, highestPrice, savings: bestPrice !== null && highestPrice !== null ? Math.max(0, highestPrice - bestPrice) : 0 };
}

async function verifyOffersWithProductPages(
  offers: RetailerCompareResult[],
  query: string,
  target: { brand?: string; variant?: string },
  statuses: RetailerStatusEntry[]
): Promise<RetailerCompareResult[]> {
  const apiUrls = apiListings(offers.filter(offer => classifyCompareOffer(query, offer, target) === 'verified_match'));
  const distinct = [...new Map(offers.map(o => [o.url, o])).values()];
  const candidates = distinct
    .filter((offer) => !statuses.some(s => s.status === 'restricted' && s.domain === identifyRetailerFromUrl(offer.url)?.domain)
      && isDirectBeautyProductUrl(offer.url) && !apiUrls.has(listingKey(offer.url))
      && offer.evidence !== 'retailer_api' && classifyCompareOffer(query, offer, target) === 'possible_match')
    .slice(0, 8);
  if (!candidates.length) return offers;
  const verified = await Promise.all(candidates.map(async (offer) => {
    try {
      const resp = await fetchRetailer(offer.url, { headers: COMMON_BROWSER_HEADERS, signal: AbortSignal.timeout(3500) });
      const html = await resp.text();
      const block = isBlockedResponse(resp.status, html);
      if (block.blocked) {
        const merchant = identifyRetailerFromUrl(offer.url);
        if (merchant) statuses.push({ retailer: merchant.name, domain: merchant.domain, status: 'restricted', reason: block.reason });
      }
      if (!resp.ok || block.blocked) return offer;
      const meta = extractPublicProductMetadata(html, parsePrice);
      if (!meta.price || !meta.title) return offer;
      const title = meta.title;
      const variantDetected = meta.size || extractSizeText([title, offer.url].join(' '));
      const updated: RetailerCompareResult = {
        ...offer,
        title,
        productTitle: title,
        price: meta.price,
        mrp: meta.mrp && meta.mrp >= meta.price ? meta.mrp : null,
        imageUrl: meta.imageUrl || offer.imageUrl,
        inStock: meta.inStock,
        stockKnown: meta.stockKnown,
        brand: meta.brand || brandFromTitle(title),
        variantDetected,
        evidence: 'product_page',
        verified: true,
        verificationStatus: 'verified_live',
        updatedAt: observedAt(resp),
      };
      return { ...updated, source: 'live' as const };
    } catch {
      return offer;
    }
  }));
  const byUrl = new Map(verified.map((offer) => [offer.url, offer]));
  return offers.map((offer) => byUrl.get(offer.url) || offer);
}

// ==============================================================================
// Store Handlers
// ==============================================================================

/**
 * 1. Tira Beauty: Search API with HTML snippet fallback
 */
function selectRetailerItem(items: any[], query: string, variant?: string) {
  const tokens = normalizeProductText(query).split(' ').filter(t => t.length > 1);
  const wanted = extractSizeText(variant || query);
  const scored = items.map(item => {
    const title = fullProductTitle(item);
    const text = normalizeProductText([item.brand?.name || item.brand, title].join(' '));
    const size = extractSizeText([title, item.quantity, item.size, item.slug].join(' '));
    if (!title || !titleMatchesRequiredType(query, title) || !sizesAreCompatible(wanted, size)) return { item, score: 0 };
    const overlap = tokens.filter(t => text.split(' ').includes(t)).length / Math.max(tokens.length, 1);
    return { item, score: overlap >= 0.5 ? overlap + Number(Boolean(wanted && size)) : 0 };
  });
  return scored.filter(r => r.score > 0).sort((a, b) => b.score - a.score)[0]?.item;
}

async function fetchTira(query: string, onRestricted: (reason: string) => void, variant?: string): Promise<RetailerCompareResult | null> {
  const directSearchUrl = `https://www.tirabeauty.com/search?q=${encodeURIComponent(query)}`;

  // 1. Tira Public JSON Search API with timeout
  try {
    const apiUrl = `https://www.tirabeauty.com/ext/search/application/api/v1.0/products?q=${encodeURIComponent(
      query
    )}&page_size=3`;
    const resp = await fetchRetailer(apiUrl, {
      headers: {
        ...COMMON_BROWSER_HEADERS,
        'Accept': 'application/json, text/plain, */*',
        'Origin': 'https://www.tirabeauty.com',
        'Referer': 'https://www.tirabeauty.com/',
      },
      signal: AbortSignal.timeout(4500),
      cf: { cacheTtl: 900, cacheEverything: true },
    } as any, onRestricted);
    if (isBlockedResponse(resp.status, '').blocked) return null;

    if (resp.ok) {
      const data = (await resp.json()) as any;
      const items = data.items || data.products || [];
      if (Array.isArray(items) && items.length > 0) {
        const item = selectRetailerItem(items, query, variant);
        if (!item) return null;
        const price = tiraSellingPrice(item);
        const mrp = parsePrice(
          item.price?.marked?.min ??
            item.price?.marked?.max ??
            item.price?.marked
        );
        const title = fullProductTitle(item);
        const slug = item.slug;
        const imageUrl =
          item.medias?.[0]?.url ||
          item.images?.[0] ||
          item.media?.[0]?.url ||
          null;
        const stock = item.sellable ?? item.is_in_stock;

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
            inStock: stock === true,
            stockKnown: typeof stock === 'boolean',
            source: 'live',
            evidence: 'retailer_api',
            brand: item.brand?.name || brandFromTitle(title),
            variantDetected: extractSizeText([title, url].join(' ')),
            updatedAt: observedAt(resp),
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
            inStock: /\bin stock\b/i.test(s.snippet),
            stockKnown: false,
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
async function fetchNykaa(query: string, onRestricted: (reason: string) => void, variant?: string): Promise<RetailerCompareResult | null> {
  const directSearchUrl = `https://www.nykaa.com/search/result/?q=${encodeURIComponent(query)}`;

  // 1. Nykaa App API with timeout
  try {
    const apiUrl = `https://www.nykaa.com/app-api/index.php/products/search?q=${encodeURIComponent(
      query
    )}&page=1`;
    const resp = await fetchRetailer(apiUrl, {
      headers: {
        ...COMMON_BROWSER_HEADERS,
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4.1 Mobile/15E148 Safari/604.1',
        'Origin': 'https://www.nykaa.com',
        'Referer': 'https://www.nykaa.com/',
      },
      signal: AbortSignal.timeout(4500),
      cf: { cacheTtl: 900, cacheEverything: true },
    } as any, onRestricted);
    if (isBlockedResponse(resp.status, '').blocked) return null;

    if (resp.ok) {
      const data = (await resp.json()) as any;
      const respObj = data.response || {};
      const products = respObj.products || respObj.items || [];
      if (Array.isArray(products) && products.length > 0) {
        const p = selectRetailerItem(products, query, variant);
        if (!p) return null;
        const price = parsePrice(
          p.final_price || p.offer_price || p.discounted_price || p.price
        );
        const mrp = parsePrice(p.mrp);
        const title = fullProductTitle(p);
        const slug = p.slug || (p.id ? `p/${p.id}` : null);
        const imageUrl = p.imageUrl || p.media?.[0]?.url || null;
        const stock = p.is_saleable ?? p.in_stock;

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
            inStock: stock === true,
            stockKnown: typeof stock === 'boolean',
            source: 'live',
            evidence: 'retailer_api',
            brand: p.brand || brandFromTitle(title),
            variantDetected: extractSizeText([title, url].join(' ')),
            updatedAt: observedAt(resp),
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
            inStock: /\bin stock\b/i.test(s.snippet),
            stockKnown: false,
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
            inStock: /\bin stock\b/i.test(s.snippet),
            stockKnown: false,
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
async function fetchPurplle(query: string, onRestricted: (reason: string) => void, variant?: string): Promise<RetailerCompareResult | null> {
  // 1. Purplle Search API with timeout
  try {
    const apiUrl = `https://www.purplle.com/api/v1/search?query=${encodeURIComponent(query)}`;
    const resp = await fetchRetailer(apiUrl, {
      headers: COMMON_BROWSER_HEADERS,
      signal: AbortSignal.timeout(4500),
      cf: { cacheTtl: 900, cacheEverything: true },
    } as any, onRestricted);
    if (isBlockedResponse(resp.status, '').blocked) return null;

    if (resp.ok) {
      const data = (await resp.json()) as any;
      const products = data.products || data.data?.products || [];
      if (Array.isArray(products) && products.length > 0) {
        const p = selectRetailerItem(products, query, variant);
        if (!p) return null;
        const price = parsePrice(p.offer_price || p.price || p.special_price);
        const mrp = parsePrice(p.mrp);
        const title = fullProductTitle(p);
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
            inStock: (p.in_stock ?? p.is_in_stock) === true,
            stockKnown: typeof (p.in_stock ?? p.is_in_stock) === 'boolean',
            source: 'live',
            evidence: 'retailer_api',
            brand: p.brand || brandFromTitle(title),
            variantDetected: extractSizeText([title, url].join(' ')),
            updatedAt: observedAt(resp),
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
            inStock: /\bin stock\b/i.test(s.snippet),
            stockKnown: false,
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
            inStock: /\bin stock\b/i.test(s.snippet),
            stockKnown: false,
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
    if (!merchant || !isDirectBeautyProductUrl(s.url)) continue;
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
        inStock: /\bin stock\b/i.test(s.snippet),
            stockKnown: false,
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
        const resp = await fetchRetailer(cand.url, {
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
        if (!meta.price || !meta.title) {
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
          stockKnown: meta.stockKnown,
          source: 'live' as const,
          evidence: 'product_page' as const,
          verificationStatus: 'verified_live' as const,
          brand: meta.brand || brandFromTitle(meta.title || cand.title),
          variantDetected: meta.size || extractSizeText(`${meta.title || cand.title} ${cand.url}`),
          category,
          updatedAt: observedAt(resp),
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
      inStock: row?.inStock === true,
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

function buildEdgeCacheKey(origin: string, endpoint: 'search' | 'compare', normalizedQuery: string, productId = '', target?: { brand?: string; variant?: string }): Request {
  const qs = new URLSearchParams({ q: normalizedQuery });
  if (productId) qs.set('id', productId);
  if (target?.brand) qs.set('brand', target.brand.toLowerCase());
  if (target?.variant) qs.set('variant', target.variant.toLowerCase());
  return new Request(`${origin}/__edge_cache/v6/${endpoint}?${qs.toString()}`, { method: 'GET' });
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
            version: '4.0.0',
            serpapiConfigured: Boolean(env?.SERPAPI_KEY),
            serperConfigured: Boolean(env?.SERPER_API_KEY),
            openBeautyFacts: true,
            scrapingantConfigured: Boolean(env?.SCRAPINGANT_KEY),
            geminiConfigured: Boolean(env?.GEMINI_API_KEY),
            cataloguePersistence: env?.CATALOGUE_KV ? 'kv' : 'edge_cache',
            runtime: 'Cloudflare Worker (Edge)',
            endpoints: ['/api/search?q=<query>', '/api/compare?title=<product title>&id=<catalogue id>', '/api/catalogue'],
            supportedD2CStores: SHOPIFY_D2C_STORES.map((s) => s.brand),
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
              'Official D2C Shopify stores first via ScrapingAnt API',
              'SerpApi Google Shopping India backup with ScrapingAnt PDP verification',
              'Auto-persisted verified exact-variant catalogue with staleness & stock pruning',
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

    // Auto-discovered verified public beauty catalogue endpoint: /api/catalogue
    if (url.pathname === '/catalogue' || url.pathname === '/api/catalogue') {
      const [products, snapshot] = await Promise.all([loadDiscoveredCatalogue(env, url.origin), loadSnapshotProducts()]);
      const seen = new Map(products.map(p => [searchGroupKey(p.title, p.brand, p.quantity), p]));
      for (const product of snapshot.values()) {
        if (!Object.hasOwn(snapshotIdentities, product.id) || !product.imageUrl?.startsWith('https://master2007-star.github.io/beauty/')) continue;
        const existing = seen.get(searchGroupKey(product.title, product.brand, product.quantity));
        const offers = (product.offers || []).filter(o => {
          const age = Date.now() - Date.parse(o.updatedAt || '');
          return age >= -60000 && age <= 30 * 86400000 && o.inStock && plausibleQuote(o) && o.mrp && o.mrp >= o.price && isDirectBeautyProductUrl(o.url);
        }).sort((a,b) => a.price - b.price);
        const best = offers[0];
        if (existing) {
          const liveHosts = new Set(existing.offers?.map(row => new URL(row.url).hostname.replace(/^www\./, '')));
          existing.offers?.push(...offers.filter(row => !liveHosts.has(new URL(row.url).hostname.replace(/^www\./, ''))));
          existing.availableStores = existing.offers?.map(row => row.retailer) || [];
        } else if (best) products.push({ ...product, offers, availableStores: offers.map(o => o.retailer),
          priceStatus: 'snapshot', priceCheckedAt: best.updatedAt, lowestPrice: best.price, mrp: best.mrp, productUrl: best.url });
      }
      enrichFromShopping(products, await recentShopping(url.origin, env));
      return new Response(
        JSON.stringify({
          updatedAt: new Date().toISOString(),
          total: products.length,
          persistence: env?.CATALOGUE_KV ? 'kv' : 'edge_cache',
          products: products.map(p => ({
            ...p, qualifies: qualifiesForShelf(p), coverageReason: (p.offers?.length || 0) < 3
              ? 'Fewer than three distinct retailers have dated offers for this exact variant.' : undefined,
          })).sort((a, b) => Number(b.qualifies) - Number(a.qualifies)),
        }),
        {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=120, s-maxage=120',
          },
        }
      );
    }

    // Beauty & Personal Care Product Search Endpoint: /api/search?q=<query>
    if (url.pathname === '/search' || url.pathname === '/api/search') {
      const rawQuery = (url.searchParams.get('q') || '').trim();
      const query = correctBeautyTypos(rawQuery);
      if (query && isNonBeautyQuery(query)) {
        return new Response(
          JSON.stringify({
            query: rawQuery,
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
      const cacheKey = query ? buildEdgeCacheKey(url.origin, 'search', 'three:' + normalizeProductText(query)) : null;
      if (edgeCache && cacheKey && url.searchParams.get('refresh') !== '1') {
        const cachedResp = await edgeCache.match(cacheKey);
        if (cachedResp) return cachedResp;
      }

      const { products, suggestions } = await getSearchProducts(query, env?.GEMINI_API_KEY, env, url.origin, ctx);
      const response = new Response(JSON.stringify({ query: rawQuery, normalizedQuery: query, category: detectProductCategory(query), total: products.length, products, suggestions }), {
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
      const rawQ = (url.searchParams.get('q') || url.searchParams.get('title') || '').trim();
      const q = correctBeautyTypos(rawQ);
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
            query: rawQ,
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

      const target = {
        brand: (url.searchParams.get('brand') || '').trim() || undefined,
        variant: (url.searchParams.get('variant') || url.searchParams.get('size') || '').trim() || undefined,
      };
      const edgeCache = getEdgeCache();
      const cacheKey = buildEdgeCacheKey(url.origin, 'compare', normalizeProductText(q), productId.toLowerCase(), target);
      if (edgeCache && url.searchParams.get('refresh') !== '1') {
        const cachedResp = await edgeCache.match(cacheKey);
        if (cachedResp) return cachedResp;
      }

      const category = detectProductCategory(q);

      const directStatuses: RetailerStatusEntry[] = [];
      const restricted = (domain: string) => (reason: string) => directStatuses.push({
        retailer: KNOWN_INDIAN_RETAILERS[domain].name, domain, status: 'restricted', reason,
      });

      const hasApprovedApis = Boolean(env?.SCRAPINGANT_KEY);
      const brandedQuery = target.brand && !coversProductName(target.brand, q) ? target.brand + ' ' + q : q;
      const shoppingQuery = [
        brandedQuery,
        target.variant && !/^standard$/i.test(target.variant) && !coversProductName(target.variant, q) ? target.variant : '',
      ].filter(Boolean).join(' ');
      const shopping = (env?.SERPAPI_KEY || env?.SERPER_API_KEY)
        ? shoppingRows(shoppingQuery, env, url.origin).then(feed => feed.offers) : Promise.resolve([]);
      // Include recent sellers from other queries only for the same named
      // product. Verification requests remain bounded to the query feed.
      const shoppingPromise = Promise.all([shopping, recentShopping(url.origin, env)]).then(([offers, recent]) => {
        const urls = new Set(offers.map(o => o.url));
        const extra = recent.filter(row => !urls.has(row.url)
          && coversProductName(brandedQuery, [row.brand, row.title, row.variantDetected].join(' ')));
        return [...offers, ...extra];
      }).then(offers => offers.map((offer): RetailerCompareResult => ({
        retailer: offer.retailer,
        domain: identifyRetailerFromUrl(offer.url)?.domain,
        title: offer.title,
        imageUrl: offer.imageUrl,
        price: offer.price,
        mrp: offer.mrp,
        discountPercent: offer.mrp ? Math.round((offer.mrp - offer.price) / offer.mrp * 100) : 0,
        inStock: false,
        url: offer.url,
        source: 'live',
        verified: false,
        verificationStatus: 'cached_live',
        matchClassification: 'possible_match',
        variantDetected: offer.variantDetected,
        brand: offer.brand,
        evidence: 'google_shopping',
        category,
        updatedAt: offer.updatedAt,
        stockKnown: false,
      }))).catch(() => [] as RetailerCompareResult[]);
      let collected: RetailerCompareResult[] = [];
      const observedStatuses: RetailerStatusEntry[] = [];

      if (hasApprovedApis && env?.SCRAPINGANT_KEY) {
        const [shopifyOffers, catalogMatches, serpOffers] = await Promise.all([
          searchOfficialShopifyStores(brandedQuery, category, env.SCRAPINGANT_KEY, {
            maxStores: 3,
            maxProductsPerStore: 3,
            requestedSize: target.variant || extractSizeText(q),
          }).catch(() => []),
          fetchCatalogMatches(q, productId).catch(() => []),
          env.SERPAPI_KEY
            ? shopping.then(verificationCandidates)
                .then(async (cands) => {
                  const verified = await Promise.allSettled(
                    cands.map((cand) => verifySerpApiCandidateViaScrapingAnt(cand, shoppingQuery, category, env))
                  );
                  return verified
                    .filter((r): r is PromiseFulfilledResult<SearchProduct | null> => r.status === 'fulfilled')
                    .map((r) => r.value)
                    .filter((v): v is SearchProduct => Boolean(v));
                })
                .catch(() => [] as SearchProduct[])
            : Promise.resolve([] as SearchProduct[]),
        ]);

        const fromShopify: RetailerCompareResult[] = shopifyOffers.map((item) => ({
          retailer: item.retailer,
          domain: item.domain,
          title: item.title,
          productTitle: item.title,
          imageUrl: item.imageUrl,
          price: item.price,
          mrp: item.mrp,
          discountPercent: item.discountPercent,
          inStock: item.inStock,
          stockKnown: true,
          url: item.url,
          productUrl: item.url,
          source: 'live',
          verified: true,
          verificationStatus: 'verified_live',
          evidence: 'retailer_api',
          brand: item.brand,
          variantDetected: item.quantity,
          category: item.category,
          updatedAt: item.updatedAt,
        }));

        const fromSerp: RetailerCompareResult[] = serpOffers.flatMap((prod) =>
          (prod.offers || []).map((offer) => ({
            retailer: offer.retailer,
            title: offer.title,
            productTitle: offer.title,
            imageUrl: prod.imageUrl,
            price: offer.price,
            mrp: offer.mrp,
            discountPercent: offer.mrp && offer.mrp > offer.price ? Math.round(((offer.mrp - offer.price) / offer.mrp) * 100) : 0,
            inStock: offer.inStock,
            stockKnown: true,
            url: offer.url,
            productUrl: offer.url,
            source: 'live' as const,
            verified: true,
            verificationStatus: 'verified_live' as const,
            evidence: offer.evidence || 'product_page',
            brand: prod.brand,
            variantDetected: offer.variantDetected,
            category: prod.category,
            updatedAt: offer.updatedAt || new Date().toISOString(),
          }))
        );

        collected = [...fromShopify, ...fromSerp, ...catalogMatches];
        if (!env.SERPAPI_KEY) {
          observedStatuses.push({
            retailer: 'Google Shopping (SerpApi)',
            domain: 'serpapi.com',
            status: 'unavailable',
            reason: 'SERPAPI_KEY not configured on Worker',
          });
        }
      } else {
        // Legacy fallback path when approved API keys are not configured.
        const [tiraRes, nykaaRes, amazonRes, purplleRes, myntraRes, catalogMatches, universalDiscovery, geminiOffers] =
          await Promise.all([
            fetchTira(q, restricted('tirabeauty.com'), target.variant).catch(() => null),
            fetchNykaa(q, restricted('nykaa.com'), target.variant).catch(() => null),
            fetchAmazon(q).catch(() => null),
            fetchPurplle(q, restricted('purplle.com'), target.variant).catch(() => null),
            fetchMyntra(q).catch(() => null),
            fetchCatalogMatches(q, productId).catch(() => []),
            discoverUniversalRetailerOffers(q, category).catch(() => ({ offers: [], statuses: [] })),
            env?.GEMINI_API_KEY
              ? fetchGeminiLiveCompare(q, category, env.GEMINI_API_KEY).catch(() => [])
              : Promise.resolve([] as RetailerCompareResult[]),
          ]);

        collected = [
          ...geminiOffers,
          tiraRes,
          nykaaRes,
          amazonRes,
          purplleRes,
          myntraRes,
          ...universalDiscovery.offers,
          ...catalogMatches,
        ].filter((result): result is RetailerCompareResult => Boolean(result));
        observedStatuses.push(...universalDiscovery.statuses, ...directStatuses);
      }

      collected = [...(await shoppingPromise), ...collected];
      const verifiedCollected = hasApprovedApis
        ? collected
        : await verifyOffersWithProductPages(collected, q, target, observedStatuses);
      const blocked = new Set(observedStatuses.filter(s => s.status === 'restricted').map(s => s.domain));
      const normalized = normalizeCompareResults(verifiedCollected.filter(o => o.source === 'snapshot' || o.evidence === 'google_shopping' || !blocked.has(identifyRetailerFromUrl(o.url)?.domain || '')), q, target);

      const statuses = new Map<string, RetailerStatusEntry>();
      for (const domain of ['nykaa.com','tirabeauty.com','purplle.com','myntra.com','amazon.in']) {
        statuses.set(domain, { retailer: KNOWN_INDIAN_RETAILERS[domain].name, domain, status: 'unavailable' });
      }
      for (const entry of observedStatuses) {
        if (statuses.get(entry.domain)?.status === 'restricted') continue;
        statuses.set(entry.domain, entry.status === 'retrieved' ? { ...entry, status: 'unavailable', reason: 'No compatible price observation' } : entry);
      }
      for (const row of normalized.results) {
        const merchant = identifyRetailerFromUrl(row.url);
        if (merchant && row.source === 'live' && statuses.get(merchant.domain)?.status !== 'restricted') {
          statuses.set(merchant.domain, { retailer: row.retailer, domain: merchant.domain, status: 'retrieved' });
        }
      }

      const responsePayload: CompareApiResponse = {
        query: rawQ,
        category,
        updatedAt: new Date().toISOString(),
        bestPrice: normalized.bestPrice,
        highestPrice: normalized.highestPrice,
        savings: normalized.savings,
        results: normalized.results,
        discoveredRetailers: [...new Set(normalized.results.map((r) => r.retailer))],
        retailerStatuses: [...statuses.values()],
        searchLinks: normalized.searchLinks,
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


