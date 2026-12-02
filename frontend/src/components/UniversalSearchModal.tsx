import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  Clock,
  ExternalLink,
  Search,
  Settings,
  Store,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { Product, RetailerOffer } from '../types';
import { ProductImage } from './ProductImage';
import { useCatalogue } from '../hooks/useCatalogue';
import { searchProductsLocal } from '../lib/matching';
import { computeVerifiedDiscount, decodeHtmlEntities, formatINR } from '../lib/validation';
import {
  detectQueryIntent,
  getRetailersForCategory,
  isNonBeautyQuery,
  registerDiscoveredRetailer,
  UNSUPPORTED_BEAUTY_MESSAGE,
} from '../lib/retailers';
import {
  clearSearchHistory,
  DEFAULT_WORKER_URL,
  getSearchHistory,
  getWorkerBaseUrl,
  recordSearchHistory,
  searchUniversalProducts,
  setWorkerBaseUrl,
  type WorkerSearchProduct,
} from '../lib/searchEngine';

interface UniversalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialQuery?: string;
  onSelectProduct?: (product: Product) => void;
}

interface DiscoveryResult {
  id: string;
  product: Product;
  stores: string[];
  source: string;
}

const BEAUTY_TRENDING = [
  'Dot & Key Sunscreen',
  'Minimalist Niacinamide',
  'Cetaphil Gentle Skin Cleanser',
  'Laneige Lip Sleeping Mask',
  'COSRX Snail Mucin',
  'Maybelline Sky High',
];

const BEAUTY_RETAILER_NAMES = [
  'Nykaa',
  'Tira Beauty',
  'Purplle',
  'Myntra',
  'Amazon India',
  'Flipkart',
  'Blinkit',
];

const normalize = (value: string) =>
  value.toLowerCase().replace(/&amp;/g, '&').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

function asProduct(item: WorkerSearchProduct): Product {
  const title = decodeHtmlEntities(item.title.trim()) || 'Beauty Product';
  const brand = decodeHtmlEntities(item.brand.trim()) || 'Beauty';
  const query = `${brand} ${title}`.trim();
  const intent = detectQueryIntent(`${query} ${item.category}`);
  const slugId = `search-${item.id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;

  const offers: RetailerOffer[] = (item.offers || []).map((offer) => {
    const reg = registerDiscoveredRetailer(offer.url || '', offer.retailer, intent.category);
    return {
      storeId: reg?.id || offer.retailer.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      storeName: offer.retailer,
      retailerDomain: reg?.domain,
      title: offer.title,
      price: offer.price,
      originalPrice: offer.mrp && offer.mrp > offer.price ? offer.mrp : undefined,
      shippingFee: null,
      isShippingDisclosed: false,
      deliveryDays: 'Check retailer',
      inStock: offer.inStock,
      stockStatus: offer.inStock ? 'In Stock' : 'Out of Stock',
      purchaseUrl: offer.url,
      sourceType: offer.verificationStatus === 'verified_live' ? 'verified_live' : 'cached',
      verificationStatus: offer.verificationStatus === 'verified_live' ? 'verified_live' : 'cached_live',
      matchClassification: offer.matchClassification,
      lastUpdated: new Date().toISOString(),
    };
  });
  if (!offers.length && item.productUrl && item.lowestPrice && item.lowestPrice > 0) {
    const storeName = item.availableStores[0] || 'Retailer';
    const reg = registerDiscoveredRetailer(item.productUrl, storeName, intent.category);
    offers.push({
      storeId: reg?.id || storeName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      storeName,
      retailerDomain: reg?.domain,
      title,
      price: item.lowestPrice,
      originalPrice: item.mrp && item.mrp > item.lowestPrice ? item.mrp : undefined,
      shippingFee: null,
      isShippingDisclosed: false,
      deliveryDays: 'Check retailer',
      inStock: true,
      stockStatus: 'In Stock',
      purchaseUrl: item.productUrl,
      sourceType: 'cached',
      verificationStatus: 'cached_live',
      matchClassification: 'possible_match',
      lastUpdated: new Date().toISOString(),
    });
  }
  const verifiedOffers = offers.filter((offer) => offer.matchClassification === 'verified_match' && offer.inStock && offer.price > 0);
  const displayPrice = verifiedOffers.length ? Math.min(...verifiedOffers.map((offer) => offer.price)) : 0;

  return {
    id: slugId,
    slug: slugId,
    name: title,
    brand,
    brandTier: 'Premium',
    category: intent.category,
    subcategory: intent.subcategory,
    quantity: item.quantity || intent.specs.size || 'Standard',
    price: displayPrice,
    originalPrice: displayPrice && item.mrp && item.mrp > displayPrice ? item.mrp : undefined,
    image: item.imageUrl || '',
    officialUrl: item.productUrl || undefined,
    officialUrlKind: item.productUrl ? 'retailer' : undefined,
    priceStatus: displayPrice ? (verifiedOffers.some((offer) => offer.sourceType === 'verified_live') ? 'live' : 'cached') : 'unavailable',
    description: `Compare Indian retailer listings for ${query} in INR. Confirm exact variant, seller, and delivery with the retailer.`,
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

function sameProduct(a: Product, b: Product) {
  const left = normalize(`${a.brand} ${a.name}`);
  const right = normalize(`${b.brand} ${b.name}`);
  if (!left || !right) return false;
  if (left === right) return true;
  const aBrand = normalize(a.brand);
  const bBrand = normalize(b.brand);
  if (aBrand && bBrand && aBrand !== bBrand) return false;
  const leftTokens = new Set(left.split(' ').filter((t) => t.length > 2));
  const rightTokens = new Set(right.split(' ').filter((t) => t.length > 2));
  if (leftTokens.size === 0 || rightTokens.size === 0) return false;
  const overlap = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  return overlap / Math.max(leftTokens.size, rightTokens.size) >= 0.85;
}

async function fetchLocalSnapshot(query: string): Promise<WorkerSearchProduct[]> {
  const base = import.meta.env.BASE_URL || '/';
  const path = `${base.endsWith('/') ? base : `${base}/`}data/live-prices.json`;
  const response = await fetch(path);
  if (!response.ok) throw new Error('Snapshot unavailable');
  const data = await response.json();
  const tokens = normalize(query).split(' ').filter((token) => token.length > 1);
  return (Object.values(data.products || {}) as Array<Record<string, unknown>>).flatMap((entry) => {
    const title = String(entry.productName || '');
    const brand = String(entry.brand || '');
    const text = normalize(`${brand} ${title}`);
    if (tokens.length && tokens.filter((token) => text.includes(token)).length / tokens.length < 0.35) return [];
    const offers = Array.isArray(entry.offers) ? (entry.offers as Array<Record<string, unknown>>) : [];
    const valid = offers.filter((offer) => offer.inStock !== false && Number(offer.price) > 0);
    const prices = valid.map((offer) => Number(offer.price));
    const mrps = offers.map((offer) => Number(offer.originalPrice)).filter((price) => price > 0);
    const lowestPrice = prices.length ? Math.min(...prices) : null;
    const mrp = mrps.length ? Math.max(...mrps) : null;
    const lowest = valid.find((offer) => Number(offer.price) === lowestPrice);
    return [
      {
        id: String(entry.productId || title).toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        title,
        brand,
        category: 'beauty',
        imageUrl: String(entry.imageUrl || entry.image || '') || null,
        lowestPrice,
        mrp,
        discountPercent: mrp && lowestPrice && mrp > lowestPrice ? Math.round(((mrp - lowestPrice) / mrp) * 100) : 0,
        availableStores: [...new Set(valid.map((offer) => String(offer.storeName || offer.storeId || '')).filter(Boolean))],
        productUrl: lowest?.resolvedUrl ? String(lowest.resolvedUrl) : lowest?.purchaseUrl ? String(lowest.purchaseUrl) : null,
        source: 'snapshot' as const,
      },
    ];
  });
}

const UniversalSearchModalContent: React.FC<Omit<UniversalSearchModalProps, 'isOpen'>> = ({
  onClose,
  initialQuery = '',
  onSelectProduct,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [workerApiUrl, setWorkerApiUrl] = useState(getWorkerBaseUrl);
  const [tempApiUrl, setTempApiUrl] = useState(workerApiUrl);
  const [isEditingApi, setIsEditingApi] = useState(false);
  const [apiStatus, setApiStatus] = useState<'idle' | 'testing' | 'valid' | 'invalid'>('idle');
  const [remoteProducts, setRemoteProducts] = useState<WorkerSearchProduct[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [selectedStores, setSelectedStores] = useState<string[]>([]);
  const [history, setHistory] = useState<string[]>(getSearchHistory);
  const inputRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(0);
  const navigate = useNavigate();
  const { products } = useCatalogue();

  useEffect(() => {
    const timer = window.setTimeout(() => inputRef.current?.focus(), 80);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  const detectedIntent = useMemo(() => detectQueryIntent(query), [query]);

  // Debounced live universal search with AbortController & stale-response protection
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return;
    }

    const controller = new AbortController();
    const currentSeq = ++seqRef.current;

    const timer = window.setTimeout(async () => {
      setIsLoading(true);
      setSearchError(false);
      try {
        const results = await searchUniversalProducts(trimmed, {
          signal: controller.signal,
          workerUrl: workerApiUrl,
        });
        if (!controller.signal.aborted && currentSeq === seqRef.current) {
          setRemoteProducts(results);
          setHistory(recordSearchHistory(trimmed));
        }
      } catch {
        if (controller.signal.aborted || currentSeq !== seqRef.current) return;
        try {
          const snap = await fetchLocalSnapshot(trimmed);
          if (!controller.signal.aborted && currentSeq === seqRef.current) {
            setRemoteProducts(snap);
          }
        } catch {
          if (!controller.signal.aborted && currentSeq === seqRef.current) {
            setRemoteProducts([]);
            setSearchError(true);
          }
        }
      } finally {
        if (!controller.signal.aborted && currentSeq === seqRef.current) {
          setIsLoading(false);
        }
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, workerApiUrl]);

  const isUnsupportedQuery = isNonBeautyQuery(query);

  const localResults = useMemo(() => {
    if (isUnsupportedQuery) return [];
    if (!query.trim()) return products.filter((product) => product.isTrending).slice(0, 8);
    return searchProductsLocal(products, query);
  }, [isUnsupportedQuery, products, query]);

  const discoveryResults = useMemo(() => {
    const rows: DiscoveryResult[] = localResults.map((product) => ({
      id: product.id,
      product,
      stores: product.storeOffers.filter((offer) => offer.inStock && offer.price > 0).map((offer) => offer.storeName),
      source: product.storeOffers.some((offer) => offer.sourceType === 'live') ? 'Live catalogue' : 'Local catalogue',
    }));

    const activeRemote = !isUnsupportedQuery && query.trim().length >= 2 ? remoteProducts : [];
    for (const remote of activeRemote) {
      const product = asProduct(remote);
      const existing = rows.find((row) => sameProduct(row.product, product));
      const stores = [...new Set([...(remote.availableStores || []), ...(existing?.stores || [])])];
      if (existing) {
        const apiPrice = product.price > 0 ? product.price : null;
        const localPrice = existing.product.price > 0 ? existing.product.price : null;
        const lowest = apiPrice && localPrice ? Math.min(apiPrice, localPrice) : apiPrice || localPrice || 0;
        existing.product = {
          ...existing.product,
          price: lowest,
          originalPrice: remote.mrp && remote.mrp > lowest ? remote.mrp : existing.product.originalPrice,
          image: existing.product.image || remote.imageUrl || '',
          officialUrl: remote.productUrl || existing.product.officialUrl,
          priceStatus: product.priceStatus === 'live' ? 'live' : existing.product.priceStatus,
          storeOffers: product.storeOffers.length ? product.storeOffers : existing.product.storeOffers,
        };
        existing.stores = stores;
        existing.source = remote.source === 'live' ? 'Live store search' : existing.source;
      } else {
        rows.push({
          id: product.id,
          product,
          stores,
          source: remote.source === 'live' ? 'Live Indian store' : 'Saved snapshot',
        });
      }
    }

    if (!selectedStores.length) return rows;
    return rows.filter((row) =>
      row.stores.some((name) => selectedStores.some((s) => name.toLowerCase().includes(s.toLowerCase())))
    );
  }, [isUnsupportedQuery, localResults, query, remoteProducts, selectedStores]);

  // Beauty retailer filter pills
  const dynamicStoreChips = useMemo(() => {
    const names = new Set<string>(BEAUTY_RETAILER_NAMES);
    for (const r of getRetailersForCategory(query.trim() ? detectedIntent.category : 'all').slice(0, 7)) {
      names.add(r.name);
    }
    for (const row of discoveryResults) {
      for (const s of row.stores) names.add(s);
    }
    return [...names].slice(0, 10);
  }, [detectedIntent.category, discoveryResults, query]);

  const toggleStore = (name: string) =>
    setSelectedStores((current) => (current.includes(name) ? current.filter((s) => s !== name) : [...current, name]));

  const testApiConnection = async () => {
    setApiStatus('testing');
    try {
      const response = await fetch(`${tempApiUrl.trim().replace(/\/+$/, '')}/health`);
      setApiStatus(response.ok ? 'valid' : 'invalid');
    } catch {
      setApiStatus('invalid');
    }
  };

  const saveApiUrl = () => {
    setWorkerApiUrl(setWorkerBaseUrl(tempApiUrl));
    setIsEditingApi(false);
  };

  const selectProduct = (product: Product) => {
    const route = product.slug || product.id;
    const activeQuery = query.trim();
    try {
      sessionStorage.setItem(`pricewise:search-product:${route}`, JSON.stringify(product));
      if (activeQuery) sessionStorage.setItem('pricewise:last-search-query', activeQuery);
    } catch {
      // Router state carries product
    }
    if (onSelectProduct) onSelectProduct(product);
    else {
      onClose();
      navigate(`/product/${route}`, { state: { product, fromDiscovery: true, searchQuery: activeQuery } });
    }
  };

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-forest-950/60 p-3 pt-4 backdrop-blur-md sm:p-6 sm:pt-8"
        role="presentation"
      >
        <motion.section
          initial={{ opacity: 0, scale: 0.98, y: -8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, y: -8 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="universal-search-title"
          className="relative flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-white/60 bg-cream/95 shadow-2xl backdrop-blur-xl"
        >
          <header className="sticky top-0 z-20 border-b border-watermelon-100 bg-white/85 p-4 backdrop-blur-md sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-watermelon-500 via-watermelon-400 to-forest-700 text-sm font-bold text-white shadow-sm">
                  IN
                </span>
                <div className="min-w-0">
                  <h2 id="universal-search-title" className="font-editorial text-xl font-bold leading-none text-forest-950 sm:text-2xl">
                    Find Your Beauty Match
                  </h2>
                  <p className="mt-1 text-[10px] uppercase tracking-[.12em] text-forest-600">
                    Skincare · Makeup · Haircare · Fragrance · Indian INR Comparison
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setIsEditingApi((value) => !value)}
                  aria-label="Search API settings"
                  aria-expanded={isEditingApi}
                  className={`grid h-11 w-11 place-items-center rounded-full border transition-colors ${
                    isEditingApi
                      ? 'border-watermelon-300 bg-watermelon-50 text-watermelon-600'
                      : 'border-transparent text-forest-600 hover:bg-watermelon-50'
                  }`}
                >
                  <Settings className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close search"
                  className="grid h-11 w-11 place-items-center rounded-full text-forest-600 hover:bg-watermelon-50 hover:text-forest-950"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Unified seamless rounded search input (no inner border box) */}
            <label className="flex min-h-12 items-center gap-3 rounded-full border-2 border-watermelon-200 bg-white px-4 shadow-soft-lift transition-colors focus-within:border-watermelon-500 focus-within:ring-2 focus-within:ring-watermelon-200/50">
              <Search aria-hidden="true" className="h-5 w-5 shrink-0 text-watermelon-500" />
              <span className="sr-only">Search beauty, skincare, haircare, and makeup products in India</span>
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search Dot & Key Sunscreen, Minimalist Niacinamide, Cetaphil, Laneige, Maybelline…"
                className="min-w-0 flex-1 border-0 bg-transparent py-3 text-sm font-medium text-forest-950 outline-none ring-0 placeholder:text-forest-400 focus:outline-none focus:ring-0 sm:text-base"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    inputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-forest-400 hover:bg-watermelon-50 hover:text-forest-900"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <kbd className="hidden rounded-md border border-watermelon-100 bg-cream px-2 py-1 text-[10px] font-bold text-forest-500 sm:block">
                ESC
              </kbd>
            </label>

            {isEditingApi && (
              <div className="mt-3 space-y-2 rounded-2xl border border-watermelon-200 bg-cream p-3">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="url"
                    aria-label="Cloudflare Worker URL"
                    value={tempApiUrl}
                    onChange={(event) => {
                      setTempApiUrl(event.target.value);
                      setApiStatus('idle');
                    }}
                    className="min-h-10 min-w-0 flex-1 rounded-xl border border-watermelon-200 bg-white px-3 text-[11px] text-forest-950"
                    placeholder={DEFAULT_WORKER_URL}
                  />
                  <button
                    type="button"
                    onClick={testApiConnection}
                    disabled={apiStatus === 'testing'}
                    className="min-h-10 rounded-xl bg-lime-200 px-4 text-[11px] font-semibold text-forest-900 disabled:opacity-60"
                  >
                    {apiStatus === 'testing' ? 'Testing…' : 'Test'}
                  </button>
                  <button
                    type="button"
                    onClick={saveApiUrl}
                    className="min-h-10 rounded-xl bg-forest-800 px-4 text-[11px] font-semibold text-white"
                  >
                    Save endpoint
                  </button>
                </div>
                <p role="status" className="text-[10px] text-forest-600">
                  {apiStatus === 'valid'
                    ? 'Worker is reachable.'
                    : apiStatus === 'invalid'
                      ? 'Worker could not be reached; local catalogue fallback remains active.'
                      : 'Debounced searches query the Worker /search endpoint with 5-minute caching and local fallback.'}
                </p>
              </div>
            )}

            {/* Indian Beauty Store Filter Chips */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className="mr-1 flex items-center gap-1 font-semibold text-forest-700">
                <span className={`h-2 w-2 rounded-full ${isLoading ? 'animate-pulse bg-watermelon-500' : 'bg-forest-600'}`} />
                {isLoading ? 'Searching Indian beauty stores…' : 'Beauty Retailers'}
              </span>
              {dynamicStoreChips.map((storeName) => {
                const active = selectedStores.includes(storeName);
                const present = discoveryResults.some((row) =>
                  row.stores.some((name) => name.toLowerCase().includes(storeName.toLowerCase()))
                );
                return (
                  <button
                    key={storeName}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleStore(storeName)}
                    className={`inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 font-semibold transition-colors ${
                      active
                        ? 'border-watermelon-500 bg-watermelon-50 text-watermelon-700'
                        : 'border-watermelon-100 bg-white text-forest-700 hover:border-watermelon-300'
                    }`}
                  >
                    <span>{storeName}</span>
                    {present && <Check aria-hidden="true" className="h-3 w-3 text-forest-600" />}
                  </button>
                );
              })}
            </div>

            {/* Trending & Search History */}
            {!query.trim() && (
              <div className="mt-3 space-y-2">
                <div className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  <span className="flex shrink-0 items-center gap-1 text-[10px] font-semibold text-forest-500">
                    <TrendingUp className="h-3 w-3 text-watermelon-500" />
                    Trending Beauty
                  </span>
                  {BEAUTY_TRENDING.map((term) => (
                    <button
                      key={term}
                      type="button"
                      onClick={() => setQuery(term)}
                      className="min-h-8 shrink-0 rounded-full border border-watermelon-100 bg-white px-3 text-[10px] font-medium text-forest-800 transition-colors hover:border-watermelon-400 hover:text-watermelon-600"
                    >
                      {term}
                    </button>
                  ))}
                </div>

                {history.length > 0 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    <span className="flex shrink-0 items-center gap-1 text-[10px] font-semibold text-forest-500">
                      <Clock className="h-3 w-3 text-forest-600" />
                      Recent
                    </span>
                    {history.slice(0, 6).map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => setQuery(term)}
                        className="min-h-7 shrink-0 rounded-full border border-forest-200/70 bg-lime-50/70 px-2.5 text-[10px] font-medium text-forest-800 hover:border-forest-400"
                      >
                        {term}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        clearSearchHistory();
                        setHistory([]);
                      }}
                      aria-label="Clear search history"
                      className="ml-auto inline-flex items-center gap-1 text-[10px] text-forest-500 hover:text-watermelon-600"
                    >
                      <Trash2 className="h-3 w-3" />
                      Clear
                    </button>
                  </div>
                )}
              </div>
            )}
          </header>

          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="font-editorial text-xl font-bold text-forest-950 sm:text-2xl">
                  {query.trim() ? `Results for “${query.trim()}”` : 'Popular in India'}
                </h3>
                <p className="mt-1 text-[11px] text-forest-600">
                  Instant local Fuse.js + live Worker retailer discovery. Select any product to inspect retailer INR offers and exact-variant evidence.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span aria-live="polite" className="text-[11px] font-semibold tabular-nums text-forest-700">
                  {discoveryResults.length} products
                </span>
                {query.trim().length >= 2 && (
                  <a
                    href={`https://www.amazon.in/s?k=${encodeURIComponent(query.trim())}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-forest-800 px-3 text-[11px] font-bold text-white transition-colors hover:bg-forest-950"
                  >
                    <span>Search Amazon.in</span>
                    <ExternalLink aria-hidden="true" className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>

            {searchError && (
              <div className="mb-4 rounded-2xl border border-watermelon-200 bg-watermelon-50 px-4 py-3 text-xs text-watermelon-800">
                Live Worker search could not be reached right now. Showing local catalogue matches where available.
              </div>
            )}

            {isLoading && (
              <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {[0, 1, 2, 3].map((n) => (
                  <div key={n} className="overflow-hidden rounded-2xl border border-watermelon-100 bg-white/80 p-2.5">
                    <div className="shimmer-active aspect-[4/5] rounded-xl bg-watermelon-50" />
                    <div className="mt-3 h-2.5 w-1/3 rounded bg-watermelon-100" />
                    <div className="mt-2 h-3 w-4/5 rounded bg-watermelon-50" />
                    <div className="mt-3 h-4 w-1/2 rounded bg-watermelon-100" />
                  </div>
                ))}
              </div>
            )}

            {discoveryResults.length > 0 ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {discoveryResults.map(({ id, product, stores, source }) => {
                  const discount = computeVerifiedDiscount(product.price, product.originalPrice);
                  const percent = discount?.percent ?? 0;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => selectProduct(product)}
                      aria-label={`Compare ${product.brand} ${product.name} across Indian stores`}
                      className="group min-w-0 overflow-hidden rounded-2xl border border-watermelon-100 bg-white/85 text-left shadow-soft-lift backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-watermelon-400 hover:shadow-luxury-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-watermelon-500"
                    >
                      <div className="relative aspect-[4/5] overflow-hidden bg-cream">
                        <ProductImage
                          src={product.image}
                          alt={`${product.brand} ${product.name}`}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          loading="lazy"
                        />
                        {percent > 0 && (
                          <span className="absolute right-2 top-2 rounded-full bg-watermelon-500 px-2 py-1 text-[9px] font-bold text-white">
                            {percent}% OFF
                          </span>
                        )}
                      </div>
                      <span className="block p-3 sm:p-3.5">
                        <span className="block truncate text-[9px] font-bold uppercase tracking-[.14em] text-watermelon-600">
                          {product.brand} · {product.category}
                        </span>
                        <span className="mt-1.5 line-clamp-2 min-h-10 font-editorial text-[15px] font-bold leading-5 text-forest-950 sm:text-base">
                          {product.name}
                        </span>
                        <span className="mt-2 flex items-baseline gap-2">
                          <span className="text-sm font-extrabold tabular-nums text-forest-950">
                            {product.price > 0 ? formatINR(product.price) : 'Check retailer'}
                          </span>
                          {discount && product.originalPrice && (
                            <s className="text-[10px] tabular-nums text-forest-400">
                              {formatINR(product.originalPrice)}
                            </s>
                          )}
                        </span>
                        <span className="mt-2 flex min-h-8 items-center gap-1 text-[9px] leading-4 text-forest-600">
                          <Store aria-hidden="true" className="h-3 w-3 shrink-0 text-watermelon-500" />
                          <span className="line-clamp-2">
                            {stores.length ? stores.join(' · ') : 'Discover Indian retailers'}
                          </span>
                        </span>
                        <span className="mt-2 flex items-center justify-between border-t border-watermelon-100 pt-2 text-[9px] font-bold uppercase tracking-[.1em] text-forest-900">
                          <span>Compare</span>
                          <span className="normal-case tracking-normal text-forest-500">{source}</span>
                          <ArrowRight
                            aria-hidden="true"
                            className="h-3.5 w-3.5 text-watermelon-500 transition-transform group-hover:translate-x-1"
                          />
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : !isLoading ? (
              <div className="rounded-3xl border border-watermelon-200 bg-white/80 p-10 text-center">
                <p className="font-editorial text-lg font-bold text-forest-950">
                  {isUnsupportedQuery ? UNSUPPORTED_BEAUTY_MESSAGE : 'No matching beauty products found yet'}
                </p>
                <p className="mt-1 text-xs text-forest-600">
                  {isUnsupportedQuery
                    ? 'Search for skincare, haircare, makeup, fragrance, or personal care products (e.g., “Dot & Key Sunscreen”, “Cetaphil Cleanser”, “Laneige Lip Mask”).'
                    : 'Try a broader beauty brand or product name (e.g., “Dot & Key Sunscreen”, “Minimalist Niacinamide”, “Cetaphil”).'}
                </p>
              </div>
            ) : null}
          </div>
        </motion.section>
      </div>
    </AnimatePresence>
  );
};

export const UniversalSearchModal: React.FC<UniversalSearchModalProps> = ({ isOpen, ...props }) => {
  if (!isOpen) return null;
  return <UniversalSearchModalContent {...props} />;
};
