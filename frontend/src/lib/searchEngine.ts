import { correctBeautyTypos, coversProductName, isMultipackOrBundleText, isValidProductImageUrl } from '../../../worker/src/feedQuality';
import { evaluateProductMatch } from './matching';
import {
  detectQueryIntent,
  extractCanonicalDomain,
  isNonBeautyQuery,
  registerDiscoveredRetailer,
} from './retailers';
import {
  decodeHtmlEntities,
  getVerifiedLowestOffer,
  acceptedPriceRows,
  isDirectProductUrl,
  isVerifiedRetailerObservation,
  parseQuantityUnit,
  sanitizeExternalUrl,
  sanitizePrice,
  toIsoOrNull,
} from './validation';
import type { Product, RetailerOffer } from '../types';

export const DEFAULT_WORKER_URL = 'https://pricewise-compare.a4megaboi.workers.dev';
const SEARCH_HISTORY_KEY = 'pricewise:search-history';
const SEARCH_CACHE_PREFIX = 'pricewise:search-cache:v1:';
const DISCOVERED_CATALOGUE_STORAGE_KEY = 'pricewise:discovered-catalogue:v1';
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export interface WorkerSearchProduct {
  id: string;
  title: string;
  brand: string;
  category: string;
  imageUrl: string | null;
  lowestPrice: number | null;
  mrp: number | null;
  discountPercent: number;
  availableStores: string[];
  productUrl?: string | null;
  source?: 'live' | 'snapshot';
  catalogueSource?: 'open_beauty_facts' | 'google_shopping';
  quantity?: string;
  offers?: Array<{
    retailer: string;
    title: string;
    price: number;
    mrp: number | null;
    inStock: boolean;
    url: string;
    source: 'live' | 'snapshot';
    matchClassification: 'verified_match' | 'possible_match';
    verificationStatus: 'verified_live' | 'cached_live' | 'snapshot';
    variantDetected?: string;
    updatedAt?: string;
    evidence?: string;
  }>;
}

export function cachedObservations(offers: RetailerOffer[]): RetailerOffer[] {
  return acceptedPriceRows(offers).filter(o => o.lastUpdated && (o.sourceType === 'cached' || o.sourceType === 'verified_live')).map(o => {
    if (o.inStock && isVerifiedRetailerObservation(o)) return o;
    return { ...o, sourceType: 'cached',
      verificationStatus: o.verificationStatus === 'imported_historical' ? 'imported_historical' : 'cached_live' };
  });
}

function verifiedEvidence(evidence: unknown, url: string): RetailerOffer['evidence'] {
  if (evidence === 'retailer_api') return evidence;
  const domain = extractCanonicalDomain(url) ?? '';
  if (evidence === 'product_page' && !/(^|\.)tirabeauty\.com$/.test(domain)) return evidence;
}

export function convertWorkerSearchProduct(item: WorkerSearchProduct): Product {
  const title = decodeHtmlEntities(String(item.title || '').trim()) || 'Beauty Product';
  const brand = decodeHtmlEntities(String(item.brand || '').trim()) || 'Beauty';
  const query = `${brand} ${title}`.trim();
  const intent = detectQueryIntent(`${query} ${item.category}`);
  const slugId = `search-${item.id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
  const quantity = item.quantity || intent.specs.size || 'Standard';
  const size = parseQuantityUnit(quantity);
  const compatible = (item.offers || []).filter(o => !isMultipackOrBundleText([o.title, o.variantDetected, o.url].join(' '))
    && coversProductName(title, [brand, o.title, o.variantDetected].join(' '))
    && (!size || (size.amount === parseQuantityUnit(o.variantDetected)?.amount && size.unit === parseQuantityUnit(o.variantDetected)?.unit)));
  const offers = acceptedPriceRows(compatible.map((offer): RetailerOffer => {
    const reg = registerDiscoveredRetailer(offer.url || '', offer.retailer, intent.category);
    const evidence = verifiedEvidence(offer.evidence, offer.url);
    const variant = parseQuantityUnit(offer.variantDetected);
    const hasStructuredMakeupVariant = evidence === 'retailer_api' && Boolean(offer.variantDetected && offer.variantDetected.trim());
    const sizeMatches = Boolean(size && variant && size.amount === variant.amount && size.unit === variant.unit)
      || (intent.category === 'makeup' && hasStructuredMakeupVariant);
    const verified = coversProductName(item.title, [offer.title, offer.variantDetected].join(' '))
      && evidence
      && offer.source === 'live'
      && offer.verificationStatus === 'verified_live'
      && offer.matchClassification === 'verified_match'
      && (intent.category !== 'makeup' || hasStructuredMakeupVariant)
      && sizeMatches
      && isDirectProductUrl(offer.url)
      && toIsoOrNull(offer.updatedAt)
      && Date.parse(toIsoOrNull(offer.updatedAt)!) <= Date.now() + 60_000
      && Date.now() - Date.parse(toIsoOrNull(offer.updatedAt)!) <= 24 * 60 * 60 * 1000
      && typeof offer.inStock === 'boolean';
    return {
      storeId: reg?.id || offer.retailer.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      storeName: offer.retailer,
      retailerDomain: reg?.domain,
      title: offer.title,
      variant: offer.variantDetected,
      price: offer.price,
      originalPrice: offer.mrp && offer.mrp >= offer.price ? offer.mrp : undefined,
      shippingFee: null,
      isShippingDisclosed: false,
      deliveryDays: 'Check retailer',
      inStock: offer.inStock === true,
      stockStatus: offer.evidence === 'google_shopping' ? 'Unavailable' : offer.inStock === true ? 'In Stock' : 'Out of Stock',
      purchaseUrl: offer.url,
      evidence,
      sourceType: verified ? 'verified_live' : 'cached',
      verificationStatus: verified ? 'verified_live' : offer.source === 'snapshot' ? 'imported_historical' : 'cached_live',
      matchClassification: verified ? 'verified_match' : 'possible_match',
      lastUpdated: toIsoOrNull(offer.updatedAt) ?? undefined,
    };
  }));
  const best = getVerifiedLowestOffer(offers);
  const displayPrice = best?.price ?? 0;
  const safeImage = isValidProductImageUrl(item.imageUrl) ? item.imageUrl!.trim() : '';
  return {
    id: slugId,
    slug: slugId,
    name: title,
    brand,
    brandTier: 'Premium',
    category: intent.category,
    subcategory: intent.subcategory,
    quantity,
    price: displayPrice,
    originalPrice: best?.originalPrice,
    image: safeImage,
    officialUrl: best?.purchaseUrl || item.productUrl || undefined,
    officialUrlKind: (best?.purchaseUrl || item.productUrl) ? 'retailer' : undefined,
    priceStatus: displayPrice ? 'live' : 'unavailable',
    liveCheckedAt: best?.lastUpdated,
    description: item.catalogueSource === 'open_beauty_facts'
      ? `Real product from the Open Beauty Facts open catalogue. Price is being checked across Indian retailers — confirm exact variant with the retailer.`
      : `Compare Indian retailer listings for ${query} in INR. Confirm exact variant, seller, and delivery with the retailer.`,
    catalogueSource: item.catalogueSource,
    keyIngredients: [],
    howToUse: {
      routine: 'AM & PM',
      stepNumber: 1,
      stepName: 'Product Details',
      instructions: 'Review specifications and seller details on the retailer page.',
    },
    storeOffers: offers,
  };
}

export interface WorkerCompareOffer {
  retailer: string;
  domain?: string;
  title?: string;
  price: number;
  mrp?: number | null;
  discountPercent?: number;
  inStock: boolean;
  url?: string;
  productUrl?: string;
  source?: 'live' | 'snapshot';
  verificationStatus?: string;
  matchClassification?: 'verified_match' | 'possible_match' | 'incompatible_mismatch';
  variantDetected?: string;
  brand?: string;
  evidence?: string;
  updatedAt?: string;
}

export interface WorkerRetailerStatus {
  retailer: string;
  domain: string;
  status: 'retrieved' | 'unavailable' | 'restricted';
  reason?: string;
}

export interface LiveCompareFetchResult {
  offers: RetailerOffer[];
  rejectedCount: number;
  discoveredRetailers: string[];
  retailerStatuses: WorkerRetailerStatus[];
  fromCache: boolean;
  updatedAt: string | null;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const searchCache = new Map<string, CacheEntry<WorkerSearchProduct[]>>();
const compareCache = new Map<string, CacheEntry<LiveCompareFetchResult>>();
const inflightSearch = new Map<string, Promise<WorkerSearchProduct[]>>();
const inflightCompare = new Map<string, Promise<LiveCompareFetchResult>>();

export function getWorkerBaseUrl(): string {
  try {
    const stored =
      localStorage.getItem('PRICEWISE_WORKER_URL') ||
      localStorage.getItem('pricewise_worker_api');
    if (stored?.trim()) return stored.trim().replace(/\/+$/, '');
  } catch {
    // Storage unavailable
  }
  const envUrl =
    (import.meta.env.VITE_COMPARE_API_URL as string | undefined) ||
    (import.meta.env.VITE_LIVE_SEARCH_API as string | undefined);
  return (envUrl?.trim() || DEFAULT_WORKER_URL).replace(/\/+$/, '');
}

export function setWorkerBaseUrl(url: string): string {
  const clean = url.trim().replace(/\/+$/, '') || DEFAULT_WORKER_URL;
  try {
    localStorage.setItem('PRICEWISE_WORKER_URL', clean);
    localStorage.setItem('pricewise_worker_api', clean);
  } catch {
    // Storage unavailable
  }
  return clean;
}

export function getSearchHistory(): string[] {
  try {
    const raw = localStorage.getItem(SEARCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function recordSearchHistory(query: string): string[] {
  const clean = query.trim();
  if (clean.length < 2) return getSearchHistory();
  const next = [clean, ...getSearchHistory().filter((q) => q.toLowerCase() !== clean.toLowerCase())].slice(0, 12);
  try {
    localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function clearSearchHistory(): void {
  try {
    localStorage.removeItem(SEARCH_HISTORY_KEY);
  } catch {
    // Ignore
  }
}

async function fetchJsonWithRetry(url: string, signal?: AbortSignal, timeoutMs = 10000): Promise<any> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    signal?.throwIfAborted();
    let retryable = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!response.ok) {
        retryable = response.status >= 500 && !response.headers?.has('retry-after');
        throw new Error(`HTTP ${response.status}`);
      }
      return await response.json();
    } catch (err) {
      lastError = err;
      if (!retryable || signal?.aborted || attempt === 1) throw err;
    } finally {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  throw lastError;
}

/** Save verified discovered products locally so reloads and product pages resolve instantly. */
export function saveDiscoveredProductsLocally(items: Product[]): void {
  if (!items.length) return;
  try {
    const existing = loadDiscoveredProductsLocally();
    const byId = new Map<string, Product>();
    for (const prod of [...existing, ...items]) {
      byId.set(prod.id, prod);
    }
    const merged = [...byId.values()].slice(-200);
    localStorage.setItem(DISCOVERED_CATALOGUE_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Storage quota or unavailable
  }
}

export function loadDiscoveredProductsLocally(): Product[] {
  try {
    const raw = localStorage.getItem(DISCOVERED_CATALOGUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Product[]) : [];
  } catch {
    return [];
  }
}

/** Fetch fresh verified auto-discovered products from Worker /api/catalogue. */
export async function fetchDiscoveredCatalogue(options: { signal?: AbortSignal; workerUrl?: string } = {}): Promise<WorkerSearchProduct[]> {
  const base = (options.workerUrl || getWorkerBaseUrl()).replace(/\/+$/, '');
  try {
    const payload = await fetchJsonWithRetry(`${base}/api/catalogue`, options.signal, 8000);
    return Array.isArray(payload?.products) ? (payload.products as WorkerSearchProduct[]) : [];
  } catch {
    return [];
  }
}

function readSessionSearchCache(cacheKey: string): WorkerSearchProduct[] | null {
  try {
    const raw = sessionStorage.getItem(SEARCH_CACHE_PREFIX + cacheKey);
    if (!raw) return null;
    const entry = JSON.parse(raw) as CacheEntry<WorkerSearchProduct[]>;
    if (entry && entry.expiresAt > Date.now() && Array.isArray(entry.value)) return entry.value;
    sessionStorage.removeItem(SEARCH_CACHE_PREFIX + cacheKey);
  } catch {
    // Storage optional
  }
  return null;
}

function writeSessionSearchCache(cacheKey: string, products: WorkerSearchProduct[]): void {
  try {
    const entry: CacheEntry<WorkerSearchProduct[]> = {
      value: products,
      expiresAt: Date.now() + CACHE_TTL_MS,
    };
    sessionStorage.setItem(SEARCH_CACHE_PREFIX + cacheKey, JSON.stringify(entry));
  } catch {
    // Storage optional
  }
}

/**
 * Search universal Indian products via the Worker with caching, deduplication, and cancellation.
 */
export async function searchUniversalProducts(
  query: string,
  options: { signal?: AbortSignal; forceRefresh?: boolean; workerUrl?: string } = {}
): Promise<WorkerSearchProduct[]> {
  const trimmed = correctBeautyTypos(query.trim());
  if (trimmed.length < 2 || isNonBeautyQuery(trimmed)) return [];

  const base = (options.workerUrl || getWorkerBaseUrl()).replace(/\/+$/, '');
  const cacheKey = base + '::' + trimmed.toLowerCase();
  const now = Date.now();
  if (!options.forceRefresh) {
    const cached = searchCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }
    const sessionCached = readSessionSearchCache(cacheKey);
    if (sessionCached) {
      searchCache.set(cacheKey, { value: sessionCached, expiresAt: now + CACHE_TTL_MS });
      return sessionCached;
    }
  }

  const existing = inflightSearch.get(cacheKey);
  if (!options.signal && existing) return existing;

  const promise = (async () => {
    try {
      const payload = await fetchJsonWithRetry(
        `${base}/api/search?q=${encodeURIComponent(trimmed)}`,
        options.signal,
        10000
      );
      const rawProducts = Array.isArray(payload?.products) ? (payload.products as WorkerSearchProduct[]) : [];
      const products: WorkerSearchProduct[] = rawProducts.filter(p => isValidProductImageUrl(p.imageUrl) && p.id && p.title && (p.catalogueSource === 'open_beauty_facts' ? Boolean(p.imageUrl) : (!p.productUrl || isDirectProductUrl(p.productUrl) || p.offers?.some(o => isDirectProductUrl(o.url))))).map((p) => ({
        ...p,
        title: decodeHtmlEntities(String(p.title || '')),
        brand: decodeHtmlEntities(String(p.brand || '')),
      }));
      const intent = detectQueryIntent(trimmed);
      for (const p of products) {
        for (const store of p.availableStores || []) {
          if (p.productUrl) {
            registerDiscoveredRetailer(p.productUrl, store, intent.category);
          }
        }
      }
      searchCache.set(cacheKey, { value: products, expiresAt: Date.now() + CACHE_TTL_MS });
      writeSessionSearchCache(cacheKey, products);
      return products;
    } finally {
      if (!options.signal) inflightSearch.delete(cacheKey);
    }
  })();

  if (!options.signal) inflightSearch.set(cacheKey, promise);
  return promise;
}

/**
 * Fetch live retailer comparison offers via the Worker with caching, deduplication,
 * dynamic retailer registration, and category-aware product matching.
 */
export async function fetchLiveRetailerOffers(params: {
  query: string;
  product?: Product;
  productId?: string;
  targetVariant?: string;
  signal?: AbortSignal;
  forceRefresh?: boolean;
}): Promise<LiveCompareFetchResult> {
  const trimmed = decodeHtmlEntities(correctBeautyTypos(params.query.trim()));
  const cacheKey = `${(params.productId || '').toLowerCase()}::${trimmed.toLowerCase()}::${(params.targetVariant || params.product?.quantity || '').toLowerCase()}`;
  const now = Date.now();

  if (!params.forceRefresh) {
    const cached = compareCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return { ...cached.value, offers: cachedObservations(cached.value.offers), fromCache: true };
    }
  }

  const existing = inflightCompare.get(cacheKey);
  if (!params.signal && existing) return existing;

  const base = getWorkerBaseUrl();
  const intent = detectQueryIntent(trimmed);

  const promise = (async (): Promise<LiveCompareFetchResult> => {
    try {
      const qs = new URLSearchParams({ title: trimmed, q: trimmed });
      if (params.forceRefresh) qs.set('refresh', '1');
      if (params.productId) qs.set('id', params.productId);
      if (params.product?.brand) qs.set('brand', params.product.brand);
      if (params.targetVariant || params.product?.quantity) qs.set('variant', params.targetVariant || params.product?.quantity || '');

      const payload = await fetchJsonWithRetry(`${base}/api/compare?${qs.toString()}`, params.signal, 11000);
      const rows = Array.isArray(payload?.results) ? (payload.results as WorkerCompareOffer[]) : [];
      const accepted: RetailerOffer[] = [];
      let rejectedCount = 0;

      for (const row of rows) {
        const cleanPrice = sanitizePrice(row.price);
        if (cleanPrice === null) continue;

        const rawUrl = row.url || row.productUrl || '';
        if (!isDirectProductUrl(rawUrl) || row.matchClassification === 'incompatible_mismatch') { rejectedCount++; continue; }
        const domain = row.domain || extractCanonicalDomain(rawUrl) || undefined;
        const registered = rawUrl
          ? registerDiscoveredRetailer(rawUrl, row.retailer, params.product?.category || intent.category)
          : null;
        const displayName = registered?.name || row.retailer;
        const id = registered?.id || row.retailer.toLowerCase().replace(/[^a-z0-9]+/g, '-');

        const url = sanitizeExternalUrl(rawUrl);

        let matchClassification: RetailerOffer['matchClassification'] = row.matchClassification === 'verified_match' ? 'verified_match' : 'possible_match';
        if (params.product) {
          const titleSizeMatch = `${row.title || ''} ${url || ''}`.match(/\b(\d+(?:\.\d+)?\s*(?:ml|g|gm))\b/i);
          const match = evaluateProductMatch(params.product, {
            brand: row.brand,
            name: row.title || '',
            quantity: row.variantDetected || (titleSizeMatch ? titleSizeMatch[1] : undefined),
            url,
            isLiveGrounded: row.source === 'live',
          });
          if (!match.compatible) {
            rejectedCount++;
            continue;
          }
          matchClassification = row.matchClassification === 'verified_match' && (match.verdict === 'exact_barcode' || match.verdict === 'verified_match')
            ? 'verified_match'
            : 'possible_match';
        }

        const cleanMrp = sanitizePrice(row.mrp);
        const mrp = cleanMrp !== null && cleanMrp >= cleanPrice ? cleanMrp : undefined;
        const direct = isDirectProductUrl(url);
        const evidence = verifiedEvidence(row.evidence, rawUrl);
        const expectedSize = parseQuantityUnit(params.targetVariant || params.product?.quantity || trimmed);
        const observedSize = parseQuantityUnit(row.variantDetected || row.title);
        const sameSize = expectedSize && observedSize && expectedSize.amount === observedSize.amount && expectedSize.unit === observedSize.unit;
        const nameMatches = coversProductName(trimmed, [row.brand, row.title, row.variantDetected].join(' '));
        const checkedAt = toIsoOrNull(row.updatedAt);
        const checkedMs = checkedAt ? Date.parse(checkedAt) : NaN;
        const fresh = Boolean(checkedAt && checkedMs <= Date.now() + 60_000 && Date.now() - checkedMs <= 24 * 60 * 60 * 1000);
        if (isMultipackOrBundleText([row.title, row.variantDetected, url].join(' ')) || (expectedSize && !sameSize) || (row.source === 'snapshot' && !nameMatches)) { rejectedCount++; continue; }
        const isVerifiedLive = nameMatches && sameSize && fresh && evidence && row.source === 'live' && row.verificationStatus === 'verified_live'
          && matchClassification === 'verified_match' && direct && typeof row.inStock === 'boolean';

        const cleanTitle = decodeHtmlEntities(String(row.title || params.product?.name || trimmed));
        accepted.push({
          storeId: id,
          storeName: displayName,
          retailerDomain: domain,
          title: cleanTitle,
          variant: row.variantDetected || (observedSize ? observedSize.raw : undefined),
          price: cleanPrice,
          originalPrice: mrp,
          shippingFee: null,
          isShippingDisclosed: false,
          deliveryDays: 'Check retailer',
          inStock: row.inStock === true,
          stockStatus: row.evidence === 'google_shopping' ? 'Unavailable' : row.inStock ? 'In Stock' : 'Out of Stock',
          purchaseUrl: url ?? '',
          evidence,
          sourceType: isVerifiedLive ? 'verified_live' : 'cached',
          verificationStatus: isVerifiedLive ? 'verified_live' : row.source === 'snapshot' ? 'imported_historical' : 'cached_live',
          lastUpdated: toIsoOrNull(row.updatedAt) ?? undefined,
          matchClassification,
        });
      }

      const safeRows = acceptedPriceRows(accepted);
      const result: LiveCompareFetchResult = {
        offers: safeRows,
        rejectedCount: rejectedCount + accepted.length - safeRows.length,
        discoveredRetailers: [...new Set(safeRows.map(o => o.storeName))],
        retailerStatuses: (Array.isArray(payload?.retailerStatuses) ? payload.retailerStatuses as WorkerRetailerStatus[] : []).map(s =>
          s.status === 'retrieved' && !safeRows.some(o => o.retailerDomain === s.domain || o.storeName === s.retailer)
            ? { ...s, status: 'unavailable', reason: 'No compatible price observation' } : s),
        fromCache: false,
        updatedAt: toIsoOrNull(payload?.updatedAt),
      };

      if (!result.offers.length) {
        const previous = compareCache.get(cacheKey);
        if (previous) return { ...result, offers: cachedObservations(previous.value.offers), fromCache: true };
      }
      compareCache.set(cacheKey, { value: result, expiresAt: Date.now() + CACHE_TTL_MS });
      return result;
    } catch (error) {
      const previous = compareCache.get(cacheKey);
      if (!previous || params.signal?.aborted) throw error;
      return { ...previous.value, offers: cachedObservations(previous.value.offers), retailerStatuses: [], fromCache: true };
    } finally {
      if (!params.signal) inflightCompare.delete(cacheKey);
    }
  })();

  if (!params.signal) inflightCompare.set(cacheKey, promise);
  return promise;
}

