import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Crown,
  Database,
  ExternalLink,
  Plus,
  RefreshCw,
  ShieldCheck,
  Store,
} from 'lucide-react';
import { useCatalogue } from '../hooks/useCatalogue';
import { getProductObservations } from '../lib/db';
import { evaluateProductMatch } from '../lib/matching';
import {
  classifySourceType,
  computePricePerUnit,
  computeVerifiedDiscount,
  formatINR,
  formatObservationDate,
  isDirectProductUrl,
  normalizeAvailability,
  sanitizeExternalUrl,
  sanitizePrice,
  toIsoOrNull,
} from '../lib/validation';
import type { LocalPriceObservation, Product, RetailerOffer } from '../types';
import { getRetailerProductUrl } from '../utils/productLinks';

interface LiveRetailerPriceComparisonProps {
  product?: Product;
  productId?: string;
  slug: string;
  productName: string;
  brand: string;
  targetVariant: string;
  fallbackOffers: RetailerOffer[];
}

interface ApiOffer {
  retailer: string;
  title?: string;
  price: number;
  mrp?: number | null;
  discountPercent?: number;
  inStock: boolean;
  url?: string;
  productUrl?: string;
  source?: string;
  availabilityStatus?: 'in_stock' | 'out_of_stock' | 'unknown';
  updatedAt?: string;
}

interface ComparePayload {
  results?: ApiOffer[];
}

const DEFAULT_WORKER_URL = 'https://pricewise-compare.a4megaboi.workers.dev';
const storeKey = (name: string) =>
  name.toLowerCase().replace(/[^a-z]/g, '').replace('amazonindia', 'amazon');

const displayStore = (name: string): RetailerOffer['storeName'] => {
  const key = storeKey(name);
  if (key === 'amazon') return 'Amazon India';
  if (key === 'tira' || key === 'tirabeauty') return 'Tira';
  if (key === 'nykaa') return 'Nykaa';
  if (key === 'purplle') return 'Purplle';
  if (key === 'myntra') return 'Myntra';
  return name as RetailerOffer['storeName'];
};

export function LiveRetailerPriceComparison({
  product,
  productId,
  productName,
  brand,
  targetVariant,
  fallbackOffers,
}: LiveRetailerPriceComparisonProps) {
  const {
    liveUpdatedLabel,
    recordObservation,
    observationVersion,
    syncLocalSnapshot,
    isSyncingSnapshot,
  } = useCatalogue();
  const [storedObservations, setStoredObservations] = useState<LocalPriceObservation[]>([]);
  const [workerOffers, setWorkerOffers] = useState<RetailerOffer[] | null>(null);
  const [isSyncingWorker, setIsSyncingWorker] = useState(false);
  const [workerStatusMsg, setWorkerStatusMsg] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [manualStore, setManualStore] = useState('Nykaa');
  const [manualPrice, setManualPrice] = useState('');
  const [manualMsg, setManualMsg] = useState<string | null>(null);
  const workerRequestRef = useRef<AbortController | null>(null);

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

  const handleImportSnapshot = async () => {
    const ok = await syncLocalSnapshot();
    setWorkerStatusMsg(
      ok
        ? 'Imported validated local price snapshot (mismatched URLs filtered cleanly).'
        : 'Local snapshot file unavailable; continuing with catalogue & IndexedDB observations.'
    );
  };

  const handleManualSyncWorker = useCallback(async () => {
    workerRequestRef.current?.abort();
    const controller = new AbortController();
    workerRequestRef.current = controller;
    setIsSyncingWorker(true);
    setWorkerStatusMsg(null);
    const timer = window.setTimeout(() => controller.abort(), 25000);
    try {
      const base = (import.meta.env.VITE_COMPARE_API_URL || DEFAULT_WORKER_URL).replace(/\/+$/, '');
      const brandPrefix = /^(unbranded|unknown|generic)$/i.test(brand.trim()) ? '' : brand.trim();
      const params = new URLSearchParams({ q: `${brandPrefix} ${productName}`.trim() });
      if (productId) params.set('id', productId);
      const response = await fetch(`${base}/compare?${params.toString()}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error(`Status ${response.status}`);
      const payload = (await response.json()) as ComparePayload;

      const accepted: RetailerOffer[] = [];
      let rejectedCount = 0;

      for (const row of payload.results || []) {
        const cleanPrice = sanitizePrice(row.price);
        if (cleanPrice === null) continue;

        const name = displayStore(row.retailer);
        const id = storeKey(row.retailer);
        const url = sanitizeExternalUrl(
          getRetailerProductUrl({ name: productName, brand }, row.retailer, row.productUrl || row.url)
        );

        if (!url) continue;
        if (product) {
          const isBeautyProduct = ['skincare', 'makeup', 'haircare', 'bodycare'].includes(product.category);
          if (isBeautyProduct) {
            const match = evaluateProductMatch(product, {
              brand: brand || undefined,
              name: row.title || productName,
              quantity: targetVariant,
              url,
            });
            if (!match.compatible) {
              rejectedCount++;
              continue;
            }
          } else {
            const expected = product.name.toLowerCase().split(/[^a-z0-9]+/).filter((token) => token.length > 2);
            const actual = String(row.title || productName).toLowerCase();
            const overlap = expected.filter((token) => actual.includes(token)).length / Math.max(1, expected.length);
            if (overlap < 0.45) {
              rejectedCount++;
              continue;
            }
          }
        }

        const cleanMrp = sanitizePrice(row.mrp);
        const mrp = cleanMrp !== null && cleanMrp > cleanPrice ? cleanMrp : undefined;
        accepted.push({
          storeId: id,
          storeName: name,
          price: cleanPrice,
          originalPrice: mrp,
          shippingFee: null,
          isShippingDisclosed: false,
          deliveryDays: 'Check retailer',
          inStock: row.availabilityStatus === 'in_stock' || row.inStock === true,
          stockStatus: row.availabilityStatus === 'in_stock' || row.inStock === true ? 'In Stock' : row.availabilityStatus === 'out_of_stock' ? 'Out of Stock' : 'Availability unknown',
          purchaseUrl: url,
          sourceType: row.source === 'live' ? 'verified_live' : row.source === 'discovery' ? 'discovery' : 'cached',
          lastUpdated: toIsoOrNull(row.updatedAt) ?? undefined,
          matchClassification: row.source === 'live' && (product?.category === 'skincare' || product?.category === 'makeup' || product?.category === 'haircare' || product?.category === 'bodycare') ? 'verified_match' : 'possible_match',
        });
      }

      setWorkerOffers(accepted);
      setWorkerStatusMsg(
        rejectedCount > 0
          ? `Retrieved ${accepted.length} retailer listings; ${rejectedCount} mismatched offers filtered out.`
          : `Retrieved ${accepted.length} retailer listings. Exact product, seller, variant and availability must be checked before purchase.`
      );
    } catch {
      if (!controller.signal.aborted) {
        setWorkerStatusMsg('Live retailer comparison is unavailable; cached and manual observations remain visible.');
      }
    } finally {
      window.clearTimeout(timer);
      if (workerRequestRef.current === controller) {
        workerRequestRef.current = null;
        setIsSyncingWorker(false);
      }
    }
  }, [brand, product, productId, productName, targetVariant]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void handleManualSyncWorker(); }, 0);
    return () => {
      window.clearTimeout(timer);
      workerRequestRef.current?.abort();
    };
  }, [handleManualSyncWorker]);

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
      chosen.set(storeKey(offer.storeName), offer);
    }

    return [...chosen.values()].sort((a, b) => {
      const aValid = sanitizePrice(a.price) !== null && a.inStock;
      const bValid = sanitizePrice(b.price) !== null && b.inStock;
      if (aValid !== bValid) return aValid ? -1 : 1;
      const aP = sanitizePrice(a.price) ?? Infinity;
      const bP = sanitizePrice(b.price) ?? Infinity;
      return aP - bP;
    });
  }, [fallbackOffers, storedObservations, workerOffers]);

  const validOffers = offers.filter(
    (offer) =>
      (offer.sourceType === 'verified_live' || offer.sourceType === 'live' || offer.sourceType === 'partner_feed') &&
      offer.inStock &&
      sanitizePrice(offer.price) !== null
  );
  const best = validOffers[0];
  const highest = validOffers.length
    ? Math.max(...validOffers.map((offer) => sanitizePrice(offer.price) ?? 0))
    : 0;

  return (
    <section
      className="space-y-5 border-t border-olive-200/80 pt-8"
      id="retailer-price-comparison-section"
    >
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-editorial text-2xl font-bold text-olive-950 sm:text-3xl">
              Retailer Price Intelligence
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-olive-300 bg-olive-50 px-3 py-1 text-xs font-semibold text-olive-800">
              <span className="h-2 w-2 rounded-full bg-olive-600" />
              {workerOffers ? 'Synced Worker Offers' : 'Local Observations'}
            </span>
          </div>
          <p className="mt-1 text-xs text-olive-700 sm:text-sm">
            Local-first observations for {targetVariant}
            {liveUpdatedLabel ? ` · Snapshot: ${liveUpdatedLabel}` : ''}. Provenance is labeled on
            every offer.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {productId && (
            <button
              type="button"
              onClick={() => setShowAddForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-olive-300 bg-white px-3.5 py-2 text-xs font-semibold text-olive-800 transition hover:bg-olive-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Log Price Observation
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleImportSnapshot()}
            disabled={isSyncingSnapshot}
            className="inline-flex items-center gap-1.5 rounded-xl border border-olive-300 bg-ivory-200 px-3.5 py-2 text-xs font-semibold text-olive-900 transition hover:bg-ivory-300 disabled:opacity-60"
          >
            <Database className="h-3.5 w-3.5" />
            {isSyncingSnapshot ? 'Importing...' : 'Import Local Snapshot'}
          </button>
          <button
            type="button"
            onClick={handleManualSyncWorker}
            disabled={isSyncingWorker}
            className="inline-flex items-center gap-1.5 rounded-xl bg-olive-800 px-3.5 py-2 text-xs font-semibold text-ivory transition hover:bg-olive-900 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncingWorker ? 'animate-spin' : ''}`} />
            {isSyncingWorker ? 'Checking live prices...' : 'Refresh live comparison'}
          </button>
        </div>
      </div>

      {workerStatusMsg && (
        <div className="rounded-xl border border-olive-200 bg-ivory-200/70 px-4 py-2 text-xs text-olive-800">
          {workerStatusMsg}
        </div>
      )}

      {manualMsg && (
        <div className="rounded-xl border border-terracotta-200 bg-terracotta-50 px-4 py-2 text-xs font-medium text-terracotta-800">
          {manualMsg}
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleSaveManualObservation}
          className="flex flex-wrap items-end gap-3 rounded-2xl border border-olive-200 bg-white p-4 shadow-soft-lift"
        >
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-olive-700 uppercase">
              Retailer
            </label>
            <select
              value={manualStore}
              onChange={(e) => setManualStore(e.target.value)}
              className="rounded-xl border border-olive-200 bg-ivory-100 px-3 py-2 text-xs font-medium text-olive-900"
            >
              <option value="Nykaa">Nykaa</option>
              <option value="Tira">Tira</option>
              <option value="Purplle">Purplle</option>
              <option value="Amazon India">Amazon India</option>
              <option value="Myntra">Myntra</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-olive-700 uppercase">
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
              className="w-36 rounded-xl border border-olive-200 bg-ivory-100 px-3 py-2 text-xs font-mono text-olive-900"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-terracotta-500 px-4 py-2 text-xs font-semibold text-white hover:bg-terracotta-600"
          >
            Save to IndexedDB
          </button>
        </form>
      )}

      {best && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-olive-300 bg-olive-50/90 px-4 py-3">
          <div>
            <p className="text-[10px] font-bold tracking-[.12em] text-olive-800 uppercase">
              Lowest Verified Live In-Stock Price
            </p>
            <p className="mt-0.5 text-sm font-semibold text-olive-950">
              <span className="price-numeric">{formatINR(best.price)}</span> on {best.storeName}
              {highest > best.price && (
                <>
                  {' '}
                  · Save <span className="price-numeric">{formatINR(highest - best.price)}</span>{' '}
                  vs highest listed offer
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-olive-700">
            <ShieldCheck className="h-4 w-4 text-olive-700" />
            <span>{offers.length} Indian retailers tracked</span>
          </div>
        </div>
      )}

      {!offers.length && (
        <div className="rounded-3xl border border-olive-200 bg-white p-8 text-center text-sm text-olive-700">
          <Store className="mx-auto mb-2 h-5 w-5 text-terracotta-500" />
          No retailer listings have been found for this product yet.
        </div>
      )}

      {offers.length > 0 && !best && (
        <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs leading-5 text-amber-900">
          No live retailer quote has confirmed both a current price and in-stock status. Cached, indexed and manual observations below are shown for reference only.
        </div>
      )}

      <div className="space-y-3">
        {offers.map((offer) => {
          const cleanPrice = sanitizePrice(offer.price);
          const discount = computeVerifiedDiscount(cleanPrice, offer.originalPrice);
          const unitCost = computePricePerUnit(cleanPrice, targetVariant);
          const safeHref = sanitizeExternalUrl(
            getRetailerProductUrl({ name: productName, brand }, offer.storeName, offer.purchaseUrl)
          );
          const isDirect = isDirectProductUrl(safeHref);
          const isBestDeal =
            Boolean(best) &&
            storeKey(best!.storeName) === storeKey(offer.storeName) &&
            offer.inStock &&
            cleanPrice !== null;

          const sourceInfo = classifySourceType(
            offer.sourceType === 'manually_curated' ? 'user_entered' : offer.sourceType
          );
          const availability = normalizeAvailability(offer.inStock, offer.stockStatus);
          const formattedDate = formatObservationDate(offer.lastUpdated);

          return (
            <div
              key={`${offer.storeId}-${offer.storeName}`}
              className={`flex flex-col justify-between gap-4 rounded-2xl border p-4 transition sm:flex-row sm:items-center ${
                isBestDeal
                  ? 'border-olive-600 bg-olive-50/70 shadow-xs'
                  : 'border-olive-200/80 bg-white'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-olive-950">{offer.storeName}</span>
                  {isBestDeal && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-olive-800 px-2.5 py-0.5 text-[10px] font-bold text-ivory">
                      <Crown className="h-3 w-3 text-terracotta-300" />
                      Lowest Stored
                    </span>
                  )}
                  <span className="rounded-full border border-olive-200 bg-ivory-200 px-2.5 py-0.5 text-[10px] font-semibold text-olive-800">
                    {sourceInfo.label}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                      availability.status === 'in_stock'
                        ? 'bg-olive-100 text-olive-800'
                        : availability.status === 'out_of_stock'
                          ? 'bg-terracotta-100 text-terracotta-800'
                          : 'bg-ivory-200 text-olive-700'
                    }`}
                  >
                    {availability.label}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-olive-700">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-terracotta-500" />
                    {formattedDate}
                  </span>
                  <span>
                    {offer.shippingFee === 0
                      ? 'Free delivery'
                      : offer.shippingFee !== null
                        ? `Shipping ${formatINR(offer.shippingFee)}`
                        : 'Shipping undisclosed'}
                  </span>
                  {!isDirect && (
                    <span className="text-[11px] text-terracotta-700">Search link fallback</span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-5 sm:justify-end">
                <div className="text-right">
                  <div className="flex items-baseline justify-end gap-2">
                    <span className="price-numeric text-xl font-bold text-olive-950">
                      {formatINR(cleanPrice)}
                    </span>
                    {discount && (
                      <span className="rounded-full bg-terracotta-500 px-2 py-0.5 text-[10px] font-bold text-white price-numeric">
                        -{discount.percent}%
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-end gap-2 text-[11px] text-olive-600 price-numeric">
                    {discount && offer.originalPrice && (
                      <span className="line-through">{formatINR(offer.originalPrice)}</span>
                    )}
                    {unitCost && <span>{unitCost.formatted}</span>}
                  </div>
                </div>

                {safeHref ? (
                  <a
                    href={safeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-olive-800 px-4 py-2.5 text-xs font-semibold text-ivory transition hover:bg-olive-950"
                  >
                    <span>{isDirect ? 'Visit Store' : 'Search Store'}</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : (
                  <span className="rounded-xl border border-olive-200 px-3 py-2 text-xs text-olive-500">
                    URL unavailable
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
