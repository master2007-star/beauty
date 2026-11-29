import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Check, ExternalLink, Search, Settings, Store, TrendingUp, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { Product, ProductCategory, RetailerOffer, Subcategory } from '../types';
import { ProductImage } from './ProductImage';
import { useCatalogue } from '../context/PriceContext';

interface UniversalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialQuery?: string;
  onSelectProduct?: (product: Product) => void;
}
interface SearchProduct {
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
}
interface DiscoveryResult { id: string; product: Product; stores: string[]; source: string; }
interface StoreMeta {
  id: string;
  name: string;
  badge: string;
  colorBg: string;
  colorText: string;
  borderColor: string;
  logoBg: string;
  getSearchUrl: (query: string) => string;
}

const STORES: StoreMeta[] = [
  { id: 'nykaa', name: 'Nykaa', badge: 'Beauty & care', colorBg: 'bg-[#FC2779]/5', colorText: 'text-[#A81756]', borderColor: 'border-[#FC2779]/20', logoBg: 'bg-[#FC2779]', getSearchUrl: (q) => `https://www.nykaa.com/search/result/?q=${encodeURIComponent(q)}` },
  { id: 'amazon', name: 'Amazon India', badge: 'Beauty', colorBg: 'bg-[#FF9900]/5', colorText: 'text-[#9C5A00]', borderColor: 'border-[#FF9900]/25', logoBg: 'bg-[#FF9900]', getSearchUrl: (q) => `https://www.amazon.in/s?k=${encodeURIComponent(q)}` },
  { id: 'tira', name: 'Tira Beauty', badge: 'Luxury & more', colorBg: 'bg-[#671A37]/5', colorText: 'text-[#671A37]', borderColor: 'border-[#671A37]/20', logoBg: 'bg-[#671A37]', getSearchUrl: (q) => `https://www.tirabeauty.com/search?q=${encodeURIComponent(q)}` },
  { id: 'purplle', name: 'Purplle', badge: 'Beauty', colorBg: 'bg-[#78206E]/5', colorText: 'text-[#78206E]', borderColor: 'border-[#78206E]/20', logoBg: 'bg-[#78206E]', getSearchUrl: (q) => `https://www.purplle.com/search?q=${encodeURIComponent(q)}` },
  { id: 'myntra', name: 'Myntra', badge: 'Beauty', colorBg: 'bg-[#EE5F73]/5', colorText: 'text-[#B23B50]', borderColor: 'border-[#EE5F73]/20', logoBg: 'bg-[#EE5F73]', getSearchUrl: (q) => `https://www.myntra.com/${encodeURIComponent(q.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''))}` },
];
const TRENDING = ['Dot & Key Sunscreen', 'Minimalist Niacinamide', 'Laneige Lip Sleeping Mask', 'COSRX Snail Mucin', 'Maybelline Sky High', 'Cetaphil Gentle Cleanser'];
const DEFAULT_WORKER_URL = 'https://pricewise-compare.a4megaboi.workers.dev';
const getInitialWorkerUrl = () => localStorage.getItem('PRICEWISE_WORKER_URL') || localStorage.getItem('pricewise_worker_api') || import.meta.env.VITE_COMPARE_API_URL || import.meta.env.VITE_LIVE_SEARCH_API || DEFAULT_WORKER_URL;
const normalize = (value: string) => value.toLowerCase().replace(/&amp;/g, '&').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

function inferCategory(item: SearchProduct): ProductCategory {
  const text = `${item.brand} ${item.title} ${item.category}`.toLowerCase();
  return /mascara|foundation|concealer|blush|eyeliner|makeup|lipstick|tint/.test(text) ? 'makeup' : 'skincare';
}
function inferSubcategory(item: SearchProduct): Subcategory {
  const text = `${item.brand} ${item.title} ${item.category}`.toLowerCase();
  if (/sunscreen|spf/.test(text)) return 'Sunscreen';
  if (/serum|niacinamide|snail mucin/.test(text)) return 'Serums';
  if (/lip|tint/.test(text)) return /tint|lipstick/.test(text) ? 'Lipstick' : 'Lip Care';
  if (/mascara|sky high/.test(text)) return 'Mascara';
  if (/moistur|cream/.test(text)) return 'Moisturiser';
  if (/foundation/.test(text)) return 'Foundation';
  if (/concealer/.test(text)) return 'Concealer';
  if (/blush/.test(text)) return 'Blush';
  return 'Face Wash';
}
function storeSearchUrl(storeId: string, query: string) {
  return STORES.find((store) => store.id === storeId || store.name.toLowerCase() === storeId.toLowerCase())?.getSearchUrl(query)
    || `https://www.google.com/search?q=${encodeURIComponent(`${storeId} ${query}`)}`;
}
function asProduct(item: SearchProduct): Product {
  const title = item.title.trim() || 'Beauty product';
  const brand = item.brand.trim() || 'Beauty';
  const query = `${brand} ${title}`.trim();
  const slugId = `search-${item.id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
  const offers: RetailerOffer[] = STORES.map((store) => {
    return {
      storeId: store.id,
      storeName: (store.id === 'amazon' ? 'Amazon India' : store.id === 'tira' ? 'Tira' : store.name) as RetailerOffer['storeName'],
      price: 0,
      originalPrice: undefined,
      shippingFee: null,
      deliveryDays: 'Check retailer',
      inStock: false,
      purchaseUrl: storeSearchUrl(store.id, query),
      sourceType: 'unavailable',
      lastUpdated: 'Not indexed',
    };
  });
  return {
    id: slugId,
    slug: slugId,
    name: title,
    brand,
    brandTier: 'Affordable',
    category: inferCategory(item),
    subcategory: inferSubcategory(item),
    quantity: 'See retailer listing',
    price: item.lowestPrice && item.lowestPrice > 0 ? item.lowestPrice : 0,
    originalPrice: item.mrp && item.mrp > 0 ? item.mrp : undefined,
    image: item.imageUrl || '',
    officialUrl: item.productUrl || undefined,
    officialUrlKind: item.productUrl ? 'retailer' : undefined,
    priceStatus: item.lowestPrice && item.lowestPrice > 0 ? (item.source === 'live' ? 'live' : 'checking') : 'unavailable',
    description: `Compare current listings for ${query} across Indian beauty stores. Confirm product size, seller and availability with the retailer.`,
    keyIngredients: [],
    howToUse: { routine: 'AM & PM', stepNumber: 1, stepName: 'As directed', instructions: 'Follow the instructions on the product packaging.' },
    storeOffers: offers,
  };
}
function matchingScore(product: Product, query: string) {
  const tokens = normalize(query).split(' ').filter((token) => token.length > 1);
  if (!tokens.length) return 1;
  const text = normalize(`${product.brand} ${product.name} ${product.category} ${product.subcategory} ${product.keyIngredients.join(' ')}`);
  return tokens.filter((token) => text.includes(token)).length / tokens.length;
}
function sameProduct(a: Product, b: Product) {
  const left = normalize(`${a.brand} ${a.name}`);
  const right = normalize(`${b.brand} ${b.name}`);
  if (!left || !right) return false;
  if (left === right || left.includes(right) || right.includes(left)) return true;
  const aBrand = normalize(a.brand);
  const bBrand = normalize(b.brand);
  if (aBrand && bBrand && aBrand !== bBrand) return false;
  const leftTokens = new Set(left.split(' '));
  const rightTokens = new Set(right.split(' '));
  const overlap = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  return overlap / Math.max(1, Math.min(leftTokens.size, rightTokens.size)) >= 0.8;
}
async function fetchLocalSnapshot(query: string): Promise<SearchProduct[]> {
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
    if (tokens.length && tokens.filter((token) => text.includes(token)).length / tokens.length < .35) return [];
    const offers = Array.isArray(entry.offers) ? entry.offers as Array<Record<string, unknown>> : [];
    const valid = offers.filter((offer) => offer.inStock !== false && Number(offer.price) > 0);
    const prices = valid.map((offer) => Number(offer.price));
    const mrps = offers.map((offer) => Number(offer.originalPrice)).filter((price) => price > 0);
    const lowestPrice = prices.length ? Math.min(...prices) : null;
    const mrp = mrps.length ? Math.max(...mrps) : null;
    const lowest = valid.find((offer) => Number(offer.price) === lowestPrice);
    return [{
      id: String(entry.productId || title).toLowerCase().replace(/[^a-z0-9]+/g, '-'), title, brand, category: 'beauty',
      imageUrl: String(entry.imageUrl || entry.image || '') || null,
      lowestPrice, mrp, discountPercent: mrp && lowestPrice && mrp > lowestPrice ? Math.round((mrp - lowestPrice) / mrp * 100) : 0,
      availableStores: [...new Set(valid.map((offer) => String(offer.storeName || offer.storeId || '')).filter(Boolean))],
      productUrl: lowest?.resolvedUrl ? String(lowest.resolvedUrl) : lowest?.purchaseUrl ? String(lowest.purchaseUrl) : null,
      source: 'snapshot' as const,
    }];
  });
}

export const UniversalSearchModal: React.FC<UniversalSearchModalProps> = ({ isOpen, onClose, initialQuery = '', onSelectProduct }) => {
  const [query, setQuery] = useState(initialQuery);
  const [workerApiUrl, setWorkerApiUrl] = useState(getInitialWorkerUrl);
  const [tempApiUrl, setTempApiUrl] = useState(workerApiUrl);
  const [isEditingApi, setIsEditingApi] = useState(false);
  const [apiStatus, setApiStatus] = useState<'idle' | 'testing' | 'valid' | 'invalid'>('idle');
  const [remoteProducts, setRemoteProducts] = useState<SearchProduct[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [selectedStores, setSelectedStores] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const { products } = useCatalogue();

  useEffect(() => { if (isOpen) { setQuery(initialQuery); window.setTimeout(() => inputRef.current?.focus(), 80); } }, [isOpen, initialQuery]);
  useEffect(() => {
    if (!isOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      if (trimmed.length > 0 && trimmed.length < 2) { setIsLoading(false); setRemoteProducts([]); return; }
      setIsLoading(true);
      setSearchError(false);
      try {
        const response = await fetch(`${workerApiUrl.trim().replace(/\/+$/, '')}/search?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal, headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error(`Search returned ${response.status}`);
        const payload = await response.json();
        setRemoteProducts(Array.isArray(payload.products) ? payload.products : []);
      } catch {
        if (controller.signal.aborted) return;
        try { setRemoteProducts(await fetchLocalSnapshot(trimmed)); }
        catch { setRemoteProducts([]); setSearchError(true); }
      } finally { if (!controller.signal.aborted) setIsLoading(false); }
    }, trimmed ? 320 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [isOpen, query, workerApiUrl]);

  const localResults = useMemo(() => {
    if (!query.trim()) return products.filter((product) => product.isTrending).slice(0, 10);
    return products.map((product) => ({ product, score: matchingScore(product, query) })).filter((row) => row.score >= .35).sort((a, b) => b.score - a.score).map((row) => row.product);
  }, [products, query]);

  const discoveryResults = useMemo(() => {
    const rows: DiscoveryResult[] = localResults.map((product) => ({
      id: product.id,
      product,
      stores: product.storeOffers.filter((offer) => offer.inStock && offer.price > 0).map((offer) => offer.storeName),
      source: product.storeOffers.some((offer) => offer.sourceType === 'live') ? 'Live catalogue' : 'PriceWise catalogue',
    }));
    for (const remote of remoteProducts) {
      const product = asProduct(remote);
      const existing = rows.find((row) => sameProduct(row.product, product));
      const stores = [...new Set([...(remote.availableStores || []), ...(existing?.stores || [])])];
      if (existing) {
        const apiPrice = remote.lowestPrice && remote.lowestPrice > 0 ? remote.lowestPrice : null;
        const localPrice = existing.product.price > 0 ? existing.product.price : null;
        const lowest = apiPrice && localPrice ? Math.min(apiPrice, localPrice) : apiPrice || localPrice || 0;
        existing.product = {
          ...existing.product,
          price: lowest,
          originalPrice: remote.mrp && remote.mrp > lowest ? remote.mrp : existing.product.originalPrice,
          image: existing.product.image || remote.imageUrl || '',
          officialUrl: remote.productUrl || existing.product.officialUrl,
          priceStatus: remote.source === 'live' ? 'live' : existing.product.priceStatus,
        };
        existing.stores = stores;
        existing.source = remote.source === 'live' ? 'Live store search' : existing.source;
      } else {
        rows.push({ id: product.id, product, stores, source: remote.source === 'live' ? 'Live store search' : 'Saved price snapshot' });
      }
    }
    if (!selectedStores.length) return rows;
    return rows.filter((row) => row.stores.some((name) => selectedStores.some((id) => name.toLowerCase().includes(id) || STORES.find((store) => store.id === id)?.name.toLowerCase() === name.toLowerCase())));
  }, [localResults, remoteProducts, selectedStores]);

  const toggleStore = (id: string) => setSelectedStores((current) => current.includes(id) ? current.filter((store) => store !== id) : [...current, id]);
  const openAllStores = () => STORES.forEach((store) => window.open(store.getSearchUrl(query.trim() || 'beauty'), '_blank', 'noopener,noreferrer'));
  const testApiConnection = async () => {
    setApiStatus('testing');
    try {
      const response = await fetch(`${tempApiUrl.trim().replace(/\/+$/, '')}/health`);
      setApiStatus(response.ok ? 'valid' : 'invalid');
    } catch { setApiStatus('invalid'); }
  };
  const saveApiUrl = () => {
    const url = tempApiUrl.trim().replace(/\/+$/, '');
    setWorkerApiUrl(url || DEFAULT_WORKER_URL);
    try { localStorage.setItem('PRICEWISE_WORKER_URL', url); localStorage.setItem('pricewise_worker_api', url); } catch { /* Browser storage can be disabled. */ }
    setIsEditingApi(false);
  };
  const selectProduct = (product: Product) => {
    const route = product.slug || product.id;
    try { sessionStorage.setItem(`pricewise:search-product:${route}`, JSON.stringify(product)); } catch { /* Router state still carries the product. */ }
    if (onSelectProduct) onSelectProduct(product);
    else { onClose(); navigate(`/product/${route}`, { state: { product, fromDiscovery: true } }); }
  };
  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#1E1918]/70 p-3 pt-4 backdrop-blur-md sm:p-6 sm:pt-8" role="presentation">
        <motion.section initial={{ opacity: 0, scale: .98, y: -8 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: .98, y: -8 }} transition={{ duration: .2, ease: 'easeOut' }} role="dialog" aria-modal="true" aria-labelledby="universal-search-title" className="relative flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-stone-200 bg-[#FAF7F5] shadow-2xl">
          <header className="sticky top-0 z-20 border-b border-stone-200/90 bg-white/95 p-4 backdrop-blur-md sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#B86B5E] via-[#C98991] to-[#1E1918] text-sm font-bold text-white">5S</span><div className="min-w-0"><h2 id="universal-search-title" className="font-editorial text-xl font-bold leading-none text-[#1E1918] sm:text-2xl">Find your beauty match</h2><p className="mt-1 text-[9px] uppercase tracking-[.13em] text-stone-500 sm:text-[10px]">A product grid first · Nykaa · Tira · Amazon · Purplle · Myntra</p></div></div>
              <div className="flex shrink-0 items-center gap-1"><button type="button" onClick={() => setIsEditingApi((value) => !value)} aria-label="Search API settings" aria-expanded={isEditingApi} className={`grid h-11 w-11 place-items-center rounded-full border transition-colors ${isEditingApi ? 'border-rose-300 bg-rose-50 text-[#B86B5E]' : 'border-transparent text-stone-500 hover:bg-stone-100'}`}><Settings className="h-4 w-4" /></button><button type="button" onClick={onClose} aria-label="Close search" className="grid h-11 w-11 place-items-center rounded-full text-stone-500 hover:bg-stone-100 hover:text-stone-900"><X className="h-5 w-5" /></button></div>
            </div>
            <label className="flex min-h-12 items-center gap-3 rounded-2xl border-2 border-stone-200 bg-white px-4 shadow-inner transition-colors focus-within:border-[#B86B5E] focus-within:ring-2 focus-within:ring-[#B86B5E]/20"><Search aria-hidden="true" className="h-5 w-5 shrink-0 text-stone-400" /><span className="sr-only">Search beauty products across stores</span><input ref={inputRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search sunscreen, lip tint, niacinamide serum…" className="min-w-0 flex-1 bg-transparent py-3 text-sm font-medium text-[#1E1918] outline-none placeholder:text-stone-400 sm:text-base" />{query && <button type="button" onClick={() => { setQuery(''); inputRef.current?.focus(); }} aria-label="Clear search" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-stone-400 hover:bg-stone-100 hover:text-stone-800"><X className="h-4 w-4" /></button>}<kbd className="hidden rounded-md border border-stone-200 bg-stone-50 px-2 py-1 text-[10px] font-bold text-stone-400 sm:block">ESC</kbd></label>
            {isEditingApi && <div className="mt-3 space-y-2 rounded-2xl border border-stone-200 bg-stone-50 p-3"><div className="flex flex-col gap-2 sm:flex-row"><input type="url" aria-label="Cloudflare Worker URL" value={tempApiUrl} onChange={(event) => { setTempApiUrl(event.target.value); setApiStatus('idle'); }} className="min-h-10 min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-3 text-[11px] text-[#1E1918]" placeholder={DEFAULT_WORKER_URL} /><button type="button" onClick={testApiConnection} disabled={apiStatus === 'testing'} className="min-h-10 rounded-xl bg-stone-200 px-4 text-[11px] font-semibold text-[#1E1918] disabled:opacity-60">{apiStatus === 'testing' ? 'Testing…' : 'Test'}</button><button type="button" onClick={saveApiUrl} className="min-h-10 rounded-xl bg-[#1E1918] px-4 text-[11px] font-semibold text-white">Save endpoint</button></div><p role="status" className="text-[10px] text-stone-500">{apiStatus === 'valid' ? 'Worker is reachable.' : apiStatus === 'invalid' ? 'Worker could not be reached; local catalogue fallback remains available.' : 'Searches call the Worker /search endpoint. The saved price snapshot is used if it is offline.'}</p></div>}
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className="mr-1 flex items-center gap-1 font-semibold text-stone-500"><span className={`h-1.5 w-1.5 rounded-full ${isLoading ? 'animate-pulse bg-[#B86B5E]' : 'bg-[#1E6B52]'}`} />{isLoading ? 'Searching stores and catalogue' : 'Store coverage'}</span>
              {STORES.map((store) => {
                const active = selectedStores.includes(store.id);
                const present = discoveryResults.some((row) => row.stores.some((name) => name.toLowerCase().includes(store.id)));
                return <button key={store.id} type="button" aria-pressed={active} onClick={() => toggleStore(store.id)} className={`inline-flex min-h-9 items-center gap-1 rounded-full border px-2.5 font-semibold transition-colors ${active ? `${store.colorBg} ${store.borderColor} ${store.colorText}` : 'border-stone-200 bg-white text-stone-500 hover:border-[#B86B5E]/50'}`}><span>{store.name}</span>{present && <Check aria-hidden="true" className="h-3 w-3" />}</button>;
              })}
            </div>
            {!query.trim() && <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"><span className="flex shrink-0 items-center gap-1 text-[10px] font-semibold text-stone-400"><TrendingUp className="h-3 w-3 text-[#B86B5E]" />Trending</span>{TRENDING.map((term) => <button key={term} type="button" onClick={() => setQuery(term)} className="min-h-9 shrink-0 rounded-full border border-stone-200 bg-white px-3 text-[10px] font-medium text-stone-600 transition-colors hover:border-[#B86B5E]/50 hover:text-[#9E5246]">{term}</button>)}</div>}
          </header>

          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><h3 className="font-editorial text-xl font-bold text-[#1E1918] sm:text-2xl">{query.trim() ? `Products matching “${query.trim()}”` : 'Beauty to discover'}</h3><p className="mt-1 text-[10px] text-stone-500">Select one product to compare its retailer listings and prices.</p></div><div className="flex items-center gap-2"><span aria-live="polite" className="text-[10px] tabular-nums text-stone-500">{discoveryResults.length} products</span><button type="button" onClick={openAllStores} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#1E1918] px-3 text-[10px] font-bold text-white transition-colors hover:bg-black"><span>Open All 5 Stores</span><ExternalLink aria-hidden="true" className="h-3 w-3" /></button></div></div>
            {isLoading && <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{[0, 1, 2, 3].map((n) => <div key={n} className="overflow-hidden rounded-2xl border border-stone-200 bg-white p-2.5"><div className="shimmer-active aspect-[4/5] rounded-xl bg-stone-100" /><div className="mt-3 h-2.5 w-1/3 rounded bg-stone-100" /><div className="mt-2 h-3 w-4/5 rounded bg-stone-100" /><div className="mt-3 h-4 w-1/2 rounded bg-stone-100" /></div>)}</div>}
            {discoveryResults.length > 0 ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {discoveryResults.map(({ id, product, stores, source }) => {
                const percent = product.originalPrice && product.price > 0 && product.originalPrice > product.price ? Math.round((product.originalPrice - product.price) / product.originalPrice * 100) : 0;
                return <button key={id} type="button" onClick={() => selectProduct(product)} aria-label={`Compare ${product.brand} ${product.name} across stores`} className="group min-w-0 overflow-hidden rounded-2xl border border-stone-200 bg-white text-left shadow-2xs transition-all hover:-translate-y-0.5 hover:border-[#B86B5E]/50 hover:shadow-luxury-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B86B5E]">
                  <div className="relative aspect-[4/5] overflow-hidden bg-[#F3EAE6]"><ProductImage src={product.image} alt={`${product.brand} ${product.name}`} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" loading="lazy" />{percent > 0 && <span className="absolute right-2 top-2 rounded-full bg-[#1E6B52] px-2 py-1 text-[9px] font-bold text-white">{percent}% OFF</span>}</div>
                  <span className="block p-3 sm:p-3.5"><span className="block truncate text-[9px] font-bold uppercase tracking-[.14em] text-[#B86B5E]">{product.brand}</span><span className="mt-1.5 line-clamp-2 min-h-10 font-editorial text-[15px] font-bold leading-5 text-[#1E1918] sm:text-base">{product.name}</span><span className="mt-2 flex items-baseline gap-2"><span className="text-sm font-extrabold tabular-nums text-[#1E1918]">{product.price > 0 ? `₹${product.price.toLocaleString('en-IN')}` : 'Check stores'}</span>{product.originalPrice && product.originalPrice > product.price && <s className="text-[10px] tabular-nums text-stone-400">₹{product.originalPrice.toLocaleString('en-IN')}</s>}</span><span className="mt-2 flex min-h-8 items-center gap-1 text-[9px] leading-4 text-stone-500"><Store aria-hidden="true" className="h-3 w-3 shrink-0 text-[#B86B5E]" /><span className="line-clamp-2">{stores.length ? stores.join(' · ') : 'Search across Indian beauty stores'}</span></span><span className="mt-2 flex items-center justify-between border-t border-stone-100 pt-2 text-[9px] font-bold uppercase tracking-[.1em] text-[#1E1918]"><span>Compare stores</span><span className="normal-case tracking-normal text-stone-400">{source}</span><ArrowRight aria-hidden="true" className="h-3.5 w-3.5 text-[#B86B5E] transition-transform group-hover:translate-x-1" /></span></span>
                </button>;
              })}
            </div> : !isLoading && <div className="rounded-3xl border border-stone-200 bg-white px-5 py-12 text-center"><span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#F3EAE6] text-[#B86B5E]"><Search className="h-5 w-5" /></span><h3 className="mt-4 font-editorial text-2xl font-bold text-[#1E1918]">{searchError ? 'Search is taking a pause' : 'No products found'}</h3><p className="mx-auto mt-2 max-w-md text-xs leading-5 text-stone-500">{searchError ? 'The live search and saved catalogue are unavailable. Try again or open a retailer search.' : 'Try a broader phrase, a brand name, or explore a trending search.'}</p><div className="mt-4 flex flex-wrap justify-center gap-2">{TRENDING.slice(0, 3).map((term) => <button key={term} type="button" onClick={() => setQuery(term)} className="min-h-10 rounded-full border border-stone-200 px-3 text-[10px] font-semibold text-stone-600 hover:border-[#B86B5E]">{term}</button>)}</div></div>}
            {searchError && discoveryResults.length > 0 && <p role="status" className="mt-4 text-center text-[10px] text-amber-800">Live search is offline; showing matching products from your saved catalogue.</p>}
            {!isLoading && discoveryResults.length > 0 && <p className="mt-4 text-right text-[9px] text-stone-400">Prices and availability can change at checkout.</p>}
          </div>
        </motion.section>
      </div>
    </AnimatePresence>
  );
};
