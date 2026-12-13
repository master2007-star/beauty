import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Crown,
  Database,
  ExternalLink,
  Plus,
  RefreshCw,
  ShieldCheck,
  Store,
  Shield,
} from 'lucide-react';
import { useCatalogue } from '../hooks/useCatalogue';
import { getProductObservations } from '../lib/db';
import {
  fetchLiveRetailerOffers,
  type WorkerRetailerStatus,
} from '../lib/searchEngine';
import {
  classifySourceType,
  computePricePerUnit,
  computeVerifiedDiscount,
  formatINR,
  formatObservationDate,
  isDirectProductUrl,
  isVerifiedLiveOffer,
  getVerifiedLowestOffer,
  normalizeAvailability,
  sanitizeExternalUrl,
  sanitizePrice,
} from '../lib/validation';
import type { LocalPriceObservation, Product, RetailerOffer } from '../types';


interface LiveRetailerPriceComparisonProps {
  product?: Product;
  productId?: string;
  slug: string;
  productName: string;
  brand: string;
  targetVariant: string;
  fallbackOffers: RetailerOffer[];
  onOffersResolved?: (offers: RetailerOffer[]) => void;
}

const storeKey = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]/g, '').replace('amazonindia', 'amazon').replace('tirabeauty', 'tira');

const displayStore = (name: string): string => {
  const key = storeKey(name);
  if (key === 'amazon') return 'Amazon India';
  if (key === 'tira') return 'Tira';
  if (key === 'nykaa') return 'Nykaa';
  if (key === 'purplle') return 'Purplle';
  if (key === 'myntra') return 'Myntra';
  return name;
};

export function LiveRetailerPriceComparison({
  product,
  productId,
  productName,
  brand,
  targetVariant,
  fallbackOffers,
  onOffersResolved,
}: LiveRetailerPriceComparisonProps) {
  const resolvedRef = useRef(onOffersResolved);
  resolvedRef.current = onOffersResolved;
  const {
    liveUpdatedLabel,
    recordObservation,
    recordVerifiedOffers,
    observationVersion,
    syncLocalSnapshot,
    isSyncingSnapshot,
  } = useCatalogue();
  const [storedObservations, setStoredObservations] = useState<LocalPriceObservation[]>([]);
  const [workerOffers, setWorkerOffers] = useState<RetailerOffer[] | null>(null);
  const [retailerStatuses, setRetailerStatuses] = useState<WorkerRetailerStatus[]>([]);
  const [isSyncingWorker, setIsSyncingWorker] = useState(false);
  const [workerStatusMsg, setWorkerStatusMsg] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [manualStore, setManualStore] = useState('Nykaa');
  const [manualPrice, setManualPrice] = useState('');
  const [manualMsg, setManualMsg] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState<'price-asc' | 'price-desc'>('price-asc');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [retailerFilter, setRetailerFilter] = useState<string>('all');
  const requestSeqRef = useRef(0);

  useEffect(() => {
    if (!productId) return;
    let active = true;
    void getProductObservations(productId).then((obs) => {
      if (active) setStoredObservations(obs);
    });
    return () => {
      active = false;
    };
  }, [productId, observationVersion]);

  const runLiveSync = useCallback(
    async (forceRefresh: boolean, signal?: AbortSignal) => {
      const query = `${brand} ${productName}`.trim();
      if (query.length < 2) return;
      const reqId = ++requestSeqRef.current;
      setIsSyncingWorker(true);
      if (forceRefresh) setWorkerStatusMsg(null);

      try {
        const res = await fetchLiveRetailerOffers({
          query,
          product,
          productId,
          targetVariant,
          signal,
          forceRefresh,
        });
        if (signal?.aborted || reqId !== requestSeqRef.current) return;

        setWorkerOffers(res.offers);
        resolvedRef.current?.(res.offers);
        if (productId) void recordVerifiedOffers(productId, res.offers);
        setRetailerStatuses(res.retailerStatuses);
        const cacheNote = res.fromCache ? ' (cached)' : '';
        setWorkerStatusMsg(
          res.rejectedCount > 0
            ? `Retrieved ${res.offers.length} Indian retailer offers${cacheNote} (${res.rejectedCount} mismatched offers filtered out).`
            : res.offers.length > 0
              ? `Retrieved ${res.offers.length} Indian retailer offers${cacheNote}.`
              : 'No additional live retailer offers returned; showing local catalogue observations.'
        );
      } catch {
        if (signal?.aborted || reqId !== requestSeqRef.current) return;
        setWorkerStatusMsg('Live Worker sync unavailable; displaying local catalogue observations.');
      } finally {
        if (!signal?.aborted && reqId === requestSeqRef.current) {
          setIsSyncingWorker(false);
        }
      }
    },
    [brand, product, productId, productName, recordVerifiedOffers, targetVariant]
  );

  // Restore automatic live price retrieval on mount/product change (with 5-min cache & abort cleanup)
  const syncRef = useRef(runLiveSync);
  syncRef.current = runLiveSync;
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        void syncRef.current(false, controller.signal);
      }
    });
    return () => controller.abort();
  }, [productId, productName, brand, targetVariant]);

  const handleImportSnapshot = async () => {
    const ok = await syncLocalSnapshot();
    setWorkerStatusMsg(
      ok
        ? 'Imported validated local price snapshot (mismatched URLs filtered cleanly).'
        : 'Local snapshot file unavailable; continuing with catalogue & IndexedDB observations.'
    );
  };

  const handleSaveManualObservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productId) return;
    const numeric = Number(manualPrice);
    const res = await recordObservation({
      productId,
      retailer: manualStore,
      observedPrice: numeric,
      note: 'User-entered price observation',
    });
    if (res.success) {
      setManualPrice('');
      setShowAddForm(false);
      setManualMsg(`Saved user observation (${formatINR(numeric)} at ${manualStore}) to IndexedDB.`);
      const refreshed = await getProductObservations(productId);
      setStoredObservations(refreshed);
    } else {
      setManualMsg(res.error ?? 'Could not save observation.');
    }
  };

  const offers = useMemo(() => {
    const chosen = new Map<string, RetailerOffer>();
    for (const offer of fallbackOffers) {
      if (offer.matchClassification === 'incompatible_mismatch') continue;
      chosen.set(storeKey(offer.storeName), offer);
    }

    // Overlay user-entered observations recorded in IndexedDB
    const userObs = storedObservations
      .filter((o) => o.sourceType === 'user_entered' && sanitizePrice(o.observedPrice) !== null)
      .sort((a, b) => String(a.observedAt).localeCompare(String(b.observedAt)));

    for (const obs of userObs) {
      const existing = chosen.get(storeKey(obs.retailer));
      chosen.set(storeKey(obs.retailer), {
        storeId: storeKey(obs.retailer),
        storeName: displayStore(obs.retailer),
        price: obs.observedPrice!,
        originalPrice: obs.originalMrp ?? existing?.originalPrice,
        shippingFee: existing?.shippingFee ?? null,
        isShippingDisclosed: existing?.isShippingDisclosed ?? false,
        deliveryDays: existing?.deliveryDays ?? 'Check retailer',
        inStock: obs.availability !== 'out_of_stock',
        stockStatus: obs.availability === 'out_of_stock' ? 'Out of Stock' : 'In Stock',
        purchaseUrl: obs.url || existing?.purchaseUrl || '',
        sourceType: 'manually_curated',
        lastUpdated: obs.observedAt ?? undefined,
      });
    }

    for (const offer of workerOffers || []) {
      const key = storeKey(offer.storeName);
      const existing = chosen.get(key);
      // Live grounded offers ALWAYS replace static snapshot/demo/historical entries;
      // keep user-entered manual observations ahead of non-live rows.
      if (offer.sourceType === 'verified_live' || offer.sourceType === 'live') {
        chosen.set(key, offer);
        continue;
      }
      if (existing?.sourceType === 'manually_curated') {
        continue;
      }
      chosen.set(key, offer);
    }

    const list = [...chosen.values()];
    const eligible = isVerifiedLiveOffer;
    return list.sort((a, b) => {
      const aEligible = eligible(a);
      const bEligible = eligible(b);
      if (aEligible !== bEligible) return aEligible ? -1 : 1;
      const aValid = sanitizePrice(a.price) !== null && a.inStock;
      const bValid = sanitizePrice(b.price) !== null && b.inStock;
      if (aValid !== bValid) return aValid ? -1 : 1;
      const aP = sanitizePrice(a.price) ?? Infinity;
      const bP = sanitizePrice(b.price) ?? Infinity;
      return sortOrder === 'price-asc' ? aP - bP : bP - aP;
    });
  }, [fallbackOffers, storedObservations, workerOffers, inStockOnly, retailerFilter, sortOrder, brand, productName]);

  const allRetailerOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const o of [...fallbackOffers, ...(workerOffers || [])]) {
      map.set(storeKey(o.storeName), o.storeName);
    }
    return [...map.entries()];
  }, [fallbackOffers, workerOffers]);

  const validOffers = offers.filter(isVerifiedLiveOffer);
  const best = getVerifiedLowestOffer(offers);
  const highest = validOffers.length
    ? Math.max(...validOffers.map((offer) => sanitizePrice(offer.totalCost ?? offer.price) ?? 0))
    : 0;

  const blockedRetailers = retailerStatuses.filter((s) => s.status !== 'retrieved');

  return (
    <section
      className="space-y-5 border-t border-watermelon-200/70 pt-8"
      id="retailer-price-comparison-section"
    >
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-editorial text-2xl font-bold text-forest-950 sm:text-3xl">
              Compare Prices Across Platforms
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-forest-300/60 bg-lime-100/80 px-3 py-1 text-xs font-semibold text-forest-800">
              <span className={`h-2 w-2 rounded-full ${isSyncingWorker ? 'animate-pulse bg-watermelon-500' : 'bg-forest-600'}`} />
              {isSyncingWorker
                ? 'Checking Live Indian Retailers...'
                : workerOffers?.some((o) => o.sourceType === 'verified_live')
                  ? 'Live + Local Observations'
                  : 'Local Observations'}
            </span>
          </div>
          <p className="mt-1 text-xs text-forest-700 sm:text-sm">
            INR observations for {targetVariant}
            {liveUpdatedLabel ? ` · Snapshot: ${liveUpdatedLabel}` : ''}. Provenance &amp; freshness labeled on every offer.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {productId && (
            <button
              type="button"
              onClick={() => setShowAddForm((prev) => !prev)}
              className="glass-surface inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-forest-800 transition hover:border-watermelon-300"
            >
              <Plus className="h-3.5 w-3.5 text-watermelon-500" />
              Log Price Observation
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleImportSnapshot()}
            disabled={isSyncingSnapshot}
            className="glass-surface inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-forest-900 transition hover:border-forest-300 disabled:opacity-60"
          >
            <Database className="h-3.5 w-3.5 text-forest-700" />
            {isSyncingSnapshot ? 'Importing...' : 'Import Local Snapshot'}
          </button>
          <button
            type="button"
            onClick={() => void runLiveSync(true)}
            disabled={isSyncingWorker}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-watermelon-500 to-watermelon-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:from-watermelon-600 hover:to-watermelon-700 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncingWorker ? 'animate-spin' : ''}`} />
            {isSyncingWorker ? 'Syncing Live...' : 'Refresh Live Prices'}
          </button>
        </div>
      </div>

      {/* Filter & Sort Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-watermelon-100 bg-white/70 px-3.5 py-2.5 text-xs backdrop-blur-sm">
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-forest-800 font-medium">
            <span>Sort:</span>
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as 'price-asc' | 'price-desc')}
              className="rounded-lg border border-watermelon-200 bg-white px-2.5 py-1 text-xs font-semibold text-forest-900"
            >
              <option value="price-asc">Lowest Price</option>
              <option value="price-desc">Highest Price</option>
            </select>
          </label>
          {allRetailerOptions.length > 1 && (
            <label className="inline-flex items-center gap-1.5 text-forest-800 font-medium">
              <span>Store:</span>
              <select
                value={retailerFilter}
                onChange={(e) => setRetailerFilter(e.target.value)}
                className="rounded-lg border border-watermelon-200 bg-white px-2.5 py-1 text-xs font-semibold text-forest-900"
              >
                <option value="all">All Retailers ({allRetailerOptions.length})</option>
                {allRetailerOptions.map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-forest-800">
          <input
            type="checkbox"
            checked={inStockOnly}
            onChange={(e) => setInStockOnly(e.target.checked)}
            className="rounded border-watermelon-300 text-watermelon-500 focus:ring-watermelon-400"
          />
          <span>In-stock only</span>
        </label>
      </div>

      {workerStatusMsg && (
        <div className="rounded-xl border border-forest-200/80 bg-lime-50/70 px-4 py-2 text-xs text-forest-800">
          {workerStatusMsg}
        </div>
      )}

      {manualMsg && (
        <div className="rounded-xl border border-watermelon-200 bg-watermelon-50 px-4 py-2 text-xs font-medium text-watermelon-800">
          {manualMsg}
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleSaveManualObservation}
          className="glass-surface flex flex-wrap items-end gap-3 rounded-2xl p-4 shadow-soft-lift"
        >
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-forest-700 uppercase">
              Retailer
            </label>
            <select
              value={manualStore}
              onChange={(e) => setManualStore(e.target.value)}
              className="rounded-xl border border-watermelon-200 bg-white px-3 py-2 text-xs font-medium text-forest-900"
            >
              <option value="Nykaa">Nykaa</option>
              <option value="Tira">Tira</option>
              <option value="Purplle">Purplle</option>
              <option value="Amazon India">Amazon India</option>
              <option value="Flipkart">Flipkart</option>
              <option value="Myntra">Myntra</option>
              <option value="Croma">Croma</option>
              <option value="Reliance Digital">Reliance Digital</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-forest-700 uppercase">
              Observed Price (INR)
            </label>
            <input
              type="number"
              required
              min={1}
              step="1"
              value={manualPrice}
              onChange={(e) => setManualPrice(e.target.value)}
              placeholder="e.g. 449"
              className="w-36 rounded-xl border border-watermelon-200 bg-white px-3 py-2 text-xs font-mono text-forest-900"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-watermelon-500 px-4 py-2 text-xs font-semibold text-white hover:bg-watermelon-600"
          >
            Save to IndexedDB
          </button>
        </form>
      )}

      {best && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-forest-300/60 bg-gradient-to-r from-lime-100/80 via-white/80 to-watermelon-50/70 px-4 py-3 backdrop-blur-sm">
          <div>
            <p className="text-[10px] font-bold tracking-[.12em] text-forest-800 uppercase">
              Lowest Verified In-Stock Offer
            </p>
            <p className="mt-0.5 text-sm font-semibold text-forest-950">
              <span className="price-numeric">{formatINR(best.price)}</span> on {best.storeName}
              {highest > best.price && (
                <>
                  {' '}
                  · Save <span className="price-numeric text-watermelon-600">{formatINR(highest - best.price)}</span>{' '}
                  vs highest listed offer
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-forest-700">
            <ShieldCheck className="h-4 w-4 text-forest-700" />
            <span>{offers.length} Indian retailers tracked</span>
          </div>
        </div>
      )}

      {!best && offers.length > 0 && (
        <div className="rounded-2xl border border-watermelon-200 bg-watermelon-50 px-4 py-3 text-xs text-watermelon-800">
          No verified exact-variant offer yet. Possible matches are shown below for retailer checking and are not used as the best price.
        </div>
      )}

      {!offers.length && (
        <div className="glass-surface rounded-3xl p-8 text-center text-sm text-forest-700">
          <Store className="mx-auto mb-2 h-5 w-5 text-watermelon-500" />
          No compatible retailer offers available for this filter.
        </div>
      )}

      <div className="space-y-3">
        {offers.filter(offer => (!inStockOnly || isVerifiedLiveOffer(offer)) && (retailerFilter === 'all' || storeKey(offer.storeName) === retailerFilter)).map((offer) => {
          const cleanPrice = isVerifiedLiveOffer(offer) ? sanitizePrice(offer.price) : null;
          const discount = computeVerifiedDiscount(cleanPrice, offer.originalPrice);
          const unitCost = computePricePerUnit(cleanPrice, targetVariant);
          const safeHref = sanitizeExternalUrl(
            offer.purchaseUrl
          );
          const isDirect = isDirectProductUrl(safeHref);
          const isBestDeal =
            Boolean(best) &&
            storeKey(best!.storeName) === storeKey(offer.storeName) &&
            offer.inStock &&
            cleanPrice !== null &&
            offer.matchClassification === 'verified_match' &&
            isDirect;

          const sourceInfo = classifySourceType(
            offer.sourceType === 'manually_curated' ? 'user_entered' : offer.sourceType
          );
          const availability = normalizeAvailability(
            offer.inStock,
            offer.stockStatus || (offer.inStock === true ? 'In Stock' : offer.inStock === false ? 'Out of Stock' : undefined)
          );
          const formattedDate = formatObservationDate(offer.lastUpdated);

          return (
            <div
              key={`${offer.storeId}-${offer.storeName}`}
              className={`flex flex-col justify-between gap-4 rounded-2xl border p-4 transition backdrop-blur-sm sm:flex-row sm:items-center ${
                isBestDeal
                  ? 'border-emerald-500/70 bg-emerald-50/60 shadow-soft-lift'
                  : 'border-watermelon-100 bg-white/80 hover:border-watermelon-300'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-forest-950">{offer.storeName}</span>
                  {isBestDeal && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#1E8E5A] px-2.5 py-0.5 text-[10px] font-bold text-white">
                      <Crown className="h-3 w-3 text-lime-300" />
                      Best Price
                    </span>
                  )}
                  <span className="rounded-full border border-watermelon-200/80 bg-cream px-2.5 py-0.5 text-[10px] font-semibold text-forest-800">
                    {sourceInfo.label}
                  </span>
                  {offer.layer && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-semibold">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                      Layer {offer.layer}
                    </span>
                  )}
                  {offer.evidence && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200 text-[10px] font-semibold">
                      <Shield className="w-3 h-3" />
                      {offer.evidence}
                    </span>
                  )}
                  {offer.checkedAt && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                      <Clock className="w-3 h-3" />
                      {formatObservationDate(offer.checkedAt)}
                    </span>
                  )}
                  <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${offer.matchClassification === 'verified_match' && isDirect ? 'bg-lime-100 text-forest-800' : 'bg-watermelon-50 text-watermelon-700'}`}>
                    {offer.matchClassification === 'verified_match' && isDirect ? 'Exact variant match' : 'Possible match — check variant'}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                      availability.status === 'in_stock'
                        ? 'bg-lime-100 text-forest-800'
                        : availability.status === 'out_of_stock'
                          ? 'bg-watermelon-100 text-watermelon-800'
                          : 'bg-cream text-forest-700'
                    }`}
                  >
                    {isVerifiedLiveOffer(offer) ? availability.label : 'Stock not verified'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-forest-700">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-watermelon-500" />
                    {formattedDate}
                  </span>
                  <span>
                    {!isVerifiedLiveOffer(offer) ? 'Delivery confirmed at checkout' : offer.shippingFee === 0
                      ? 'Free delivery'
                      : offer.shippingFee !== null
                        ? `Shipping ${formatINR(offer.shippingFee)}`
                        : 'Shipping undisclosed'}
                  </span>
                  {!isDirect && (
                    <span className="text-[11px] text-watermelon-700">Search link fallback</span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-5 sm:justify-end">
                <div className="text-right">
                  <div className="flex items-baseline justify-end gap-2">
                    <span className="price-numeric text-xl font-bold text-forest-950">
                      {cleanPrice === null ? 'Price not verified' : formatINR(cleanPrice)}
                    </span>
                    {discount && (
                      <span className="rounded-full bg-watermelon-500 px-2 py-0.5 text-[10px] font-bold text-white price-numeric">
                        -{discount.percent}%
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-end gap-2 text-[11px] text-forest-600 price-numeric">
                    {discount && offer.originalPrice && (
                      <span className="line-through">{formatINR(offer.originalPrice)}</span>
                    )}
                    {unitCost && <span>{unitCost.formatted}</span>}
                  </div>
                </div>

                {safeHref && isDirect ? (
                  <a
                    href={safeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-forest-800 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-forest-950"
                  >
                    <span>{isVerifiedLiveOffer(offer) ? 'Buy' : 'Check product'}</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : (
                  <span className="rounded-xl border border-watermelon-200 px-3 py-2 text-xs text-forest-500">
                    URL unavailable
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {blockedRetailers.length > 0 && (
        <div className="rounded-2xl border border-watermelon-200/70 bg-white/60 p-3 text-xs text-forest-700">
          <p className="flex items-center gap-1.5 font-semibold text-forest-900">
            <AlertTriangle className="h-3.5 w-3.5 text-watermelon-500" />
            Retailers Unavailable / Restricted ({blockedRetailers.length})
          </p>
          <p className="mt-1 text-[11px] text-forest-600">
            {blockedRetailers.map((b) => `${b.retailer} (${b.reason || b.status})`).join(' · ')}
          </p>
        </div>
      )}
    </section>
  );
}



