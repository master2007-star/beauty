import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Crown, Clock, ShieldCheck, Store } from 'lucide-react';
import { getRetailerProductUrl, isProductSearchUrl } from '../utils/productLinks';
import { useCatalogue } from '../context/PriceContext';
import type { RetailerOffer } from '../types';

interface LiveRetailerPriceComparisonProps {
  productId?: string;
  slug: string;
  productName: string;
  brand: string;
  targetVariant: string;
  fallbackOffers: RetailerOffer[];
}
interface ApiOffer {
  retailer: string; title?: string; price: number; mrp?: number | null; discountPercent?: number;
  inStock: boolean; url?: string; productUrl?: string; source?: string; updatedAt?: string;
}
interface ComparePayload { results?: ApiOffer[]; }
const DEFAULT_WORKER_URL = 'https://pricewise-compare.a4megaboi.workers.dev';
const storeKey = (name: string) => name.toLowerCase().replace(/[^a-z]/g, '').replace('amazonindia', 'amazon');
const displayStore = (name: string): RetailerOffer['storeName'] => {
  const key = storeKey(name);
  if (key === 'amazon') return 'Amazon India';
  if (key === 'tira' || key === 'tirabeauty') return 'Tira';
  if (key === 'nykaa') return 'Nykaa';
  if (key === 'purplle') return 'Purplle';
  if (key === 'myntra') return 'Myntra';
  return name as RetailerOffer['storeName'];
};

const STORE_PALETTES: Record<string, { text: string; bg: string }> = {
  nykaa: { text: 'text-pink-700', bg: 'bg-pink-100/80 border-pink-200' },
  amazon: { text: 'text-amber-800', bg: 'bg-amber-100/80 border-amber-200' },
  tira: { text: 'text-rose-900', bg: 'bg-rose-100/80 border-rose-200' },
  purplle: { text: 'text-purple-700', bg: 'bg-purple-100/80 border-purple-200' },
  myntra: { text: 'text-rose-700', bg: 'bg-rose-100/80 border-rose-200' },
};

export function LiveRetailerPriceComparison({ productId, productName, brand, targetVariant, fallbackOffers }: LiveRetailerPriceComparisonProps) {
  const { liveUpdatedLabel } = useCatalogue();
  const [liveOffers, setLiveOffers] = useState<RetailerOffer[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [apiUnavailable, setApiUnavailable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const base = (import.meta.env.VITE_COMPARE_API_URL || DEFAULT_WORKER_URL).replace(/\/+$/, '');
    const params = new URLSearchParams({ q: `${brand} ${productName}`.trim() });
    if (productId) params.set('id', productId);
    fetch(`${base}/compare?${params.toString()}`, { signal: controller.signal, headers: { Accept: 'application/json' } })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Compare returned ${response.status}`);
        return response.json() as Promise<ComparePayload>;
      })
      .then((payload) => {
        const offers = (payload.results || []).filter((row) => Number(row.price) > 0).map((row): RetailerOffer => {
          const name = displayStore(row.retailer);
          const id = storeKey(row.retailer);
          const url = getRetailerProductUrl({ name: productName, brand }, row.retailer, row.productUrl || row.url);
          return {
            storeId: id, storeName: name, price: Number(row.price), originalPrice: row.mrp && Number(row.mrp) >= Number(row.price) ? Number(row.mrp) : undefined,
            shippingFee: null, isShippingDisclosed: false, deliveryDays: 'Check retailer', inStock: row.inStock === true,
            stockStatus: row.inStock ? 'In Stock' : 'Out of Stock', purchaseUrl: url,
            sourceType: row.source === 'live' ? 'live' : 'cached', lastUpdated: row.updatedAt ? new Date(row.updatedAt).toLocaleString('en-IN') : 'Recently checked',
          };
        });
        setLiveOffers(offers);
        setApiUnavailable(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setApiUnavailable(true);
      })
      .finally(() => { if (!controller.signal.aborted) setIsLoading(false); });
    return () => controller.abort();
  }, [productId, brand, productName]);

  const offers = useMemo(() => {
    const chosen = new Map<string, RetailerOffer>();
    for (const offer of fallbackOffers) chosen.set(storeKey(offer.storeName), offer);
    for (const offer of liveOffers || []) chosen.set(storeKey(offer.storeName), offer);
    return [...chosen.values()].sort((a, b) => Number(b.inStock) - Number(a.inStock) || ((a.price > 0 ? a.price : Infinity) - (b.price > 0 ? b.price : Infinity)));
  }, [fallbackOffers, liveOffers]);
  const validOffers = offers.filter((offer) => offer.inStock && offer.price > 0);
  const best = validOffers[0];
  const highest = validOffers.length ? Math.max(...validOffers.map((offer) => offer.price)) : 0;

  return <section className="space-y-5 border-t border-rose-200/80 pt-8" id="retailer-price-comparison-section">
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
      <div>
        <div className="flex flex-wrap items-center gap-2.5"><h2 className="font-editorial text-2xl font-bold text-espresso-950 sm:text-3xl">Retailer Price Intelligence</h2><span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${apiUnavailable ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-emerald-200 bg-emerald-100 text-emerald-800'}`}><span className={`h-2 w-2 rounded-full ${isLoading ? 'animate-pulse bg-amber-500' : apiUnavailable ? 'bg-amber-500' : 'bg-emerald-500'}`} />{isLoading ? 'Checking live stores' : apiUnavailable ? 'Saved offers' : 'Live comparison'}</span></div>
        <p className="mt-1 text-xs text-espresso-600 sm:text-sm">{apiUnavailable ? 'Live comparison is unavailable right now; showing saved retailer offers.' : `Prices for ${targetVariant}${liveUpdatedLabel ? ` • Snapshot: ${liveUpdatedLabel}` : ''}. Confirm stock and delivery at checkout.`}</p>
      </div>
      <div className="hidden shrink-0 items-center space-x-1.5 text-xs text-espresso-500 sm:flex"><ShieldCheck className="h-4 w-4 text-emerald-600" /><span>{offers.length} Indian retailer offers</span></div>
    </div>

    {best && <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-4 py-3"><div><p className="text-[10px] font-bold uppercase tracking-[.12em] text-emerald-800">Best available price</p><p className="mt-0.5 text-sm font-semibold text-espresso-900">₹{best.price.toLocaleString('en-IN')} on {best.storeName}{highest > best.price ? ` · Save ₹${(highest - best.price).toLocaleString('en-IN')} vs highest in-stock offer` : ''}</p></div><button type="button" onClick={() => offers.forEach((offer) => window.open(getRetailerProductUrl({ name: productName, brand }, offer.storeName, offer.purchaseUrl), '_blank', 'noopener,noreferrer'))} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-espresso-900 px-4 text-xs font-bold text-white hover:bg-espresso-950"><span>Open All Stores</span><ExternalLink className="h-3.5 w-3.5" /></button></div>}

    {isLoading && <div aria-label="Loading live retailer comparisons" className="grid gap-3 sm:grid-cols-2">{[0,1,2,3].map((item) => <div key={item} className="h-28 animate-pulse rounded-3xl border border-rose-100 bg-white" />)}</div>}
    {!offers.length && !isLoading && <div className="rounded-3xl border border-rose-100 bg-white p-8 text-center text-sm text-espresso-700"><Store className="mx-auto mb-2 h-5 w-5 text-rose-500" />No retailer offers are currently listed. Try again later.</div>}

    <div className="space-y-3">
      {offers.map((offer) => {
        const retailerKey = storeKey(offer.storeName);
        const fallbackHref = getRetailerProductUrl({ name: productName, brand }, offer.storeName, offer.purchaseUrl);
        const href = fallbackHref;
        const isBestDeal = best?.storeId === offer.storeId && offer.inStock && offer.price > 0;
        const savings = highest > offer.price && offer.inStock ? highest - offer.price : 0;
        const discount = offer.originalPrice && offer.originalPrice > offer.price ? Math.round((offer.originalPrice - offer.price) / offer.originalPrice * 100) : 0;
        const palette = STORE_PALETTES[retailerKey] || { text: 'text-espresso-800', bg: 'bg-ivory-100 border-rose-200' };
        const hasPrice = offer.price > 0;
        const searched = isProductSearchUrl(href);
        return <div key={offer.storeId} className={`flex flex-col justify-between gap-4 rounded-3xl border p-4 transition-colors md:flex-row md:items-center sm:p-5 ${isBestDeal ? 'border-emerald-300 bg-emerald-50/40 shadow-luxury-card' : 'border-rose-100 bg-white shadow-soft-lift hover:border-rose-300'}`}>
          <div className="min-w-0 flex-1 space-y-1.5"><div className="flex flex-wrap items-center gap-2"><span className={`rounded-md border px-2.5 py-0.5 text-xs font-extrabold ${palette.bg} ${palette.text}`}>{offer.storeName}</span>{isBestDeal && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-3 py-0.5 text-xs font-bold text-white"><Crown className="h-3.5 w-3.5" />BEST DEAL</span>}{savings > 0 && <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">Save ₹{savings.toLocaleString('en-IN')}{discount ? ` · ${discount}% OFF` : ''}</span>}</div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-espresso-600"><span className={offer.inStock ? 'font-semibold text-emerald-700' : 'font-semibold text-rose-600'}>{offer.inStock ? 'In Stock' : hasPrice ? 'Out of Stock' : 'Check Store'}</span><span>•</span><span>{targetVariant}</span><span>•</span><span className="inline-flex items-center gap-1 text-espresso-500"><Clock className="h-3 w-3" />{offer.sourceType === 'live' ? 'Live' : offer.sourceType === 'cached' ? 'Snapshot' : 'Catalogue'} · {offer.lastUpdated || liveUpdatedLabel || 'Recently checked'}</span></div>
          </div>
          <div className="shrink-0 md:text-right">{hasPrice ? <><div className="flex items-baseline gap-2 md:justify-end"><span className="font-sans text-2xl font-black tabular-nums text-espresso-950">₹{offer.price.toLocaleString('en-IN')}</span>{offer.originalPrice && offer.originalPrice > offer.price && <span className="text-sm text-espresso-400 line-through tabular-nums">₹{offer.originalPrice.toLocaleString('en-IN')}</span>}</div>{discount > 0 && <span className="text-[11px] font-semibold text-emerald-700">{discount}% off MRP</span>}</> : <span className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-espresso-700">Check live on store</span>}</div>
          <a href={href} target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-2xl px-5 py-3 text-xs font-bold tracking-wide shadow-xs transition-colors ${isBestDeal ? 'bg-espresso-900 text-ivory hover:bg-espresso-950' : 'border border-rose-200 bg-white text-espresso-800 hover:bg-rose-50'}`}><span>{searched ? `Search on ${offer.storeName}` : hasPrice ? `Buy on ${offer.storeName} at ₹${offer.price.toLocaleString('en-IN')}` : `Open ${offer.storeName}`}</span><ExternalLink className="h-3.5 w-3.5" /></a>
        </div>;
      })}
    </div>
  </section>;
}
