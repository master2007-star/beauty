import { coversProductName } from '../../../worker/src/feedQuality';
import {
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { PRODUCTS_DATA } from '../data/products';
import { DISCOVERY_PRODUCTS } from '../data/discoveryProducts';
import {
  addUserPriceObservation,
  db,
  ensureLocalDatabaseSeeded,
} from '../lib/db';
import { evaluateProductMatch } from '../lib/matching';
import {
  acceptedPriceRows,
  computePricePerUnit,
  extractGtinFromProduct,
  getVerifiedLowestOffer,
  isDirectProductUrl,
  isVerifiedLiveOffer,
  parseValidDate,
  preferRetailerObservation,
  sanitizeExternalUrl,
  sanitizePrice,
  toIsoOrNull,
  verifiedOfferTotal,
} from '../lib/validation';
import type { LocalPriceObservation, Product, RetailerOffer } from '../types';
import { PriceContext } from './priceContextValue';
import { isFreshSnapshot, livePriceSnapshotUrl, snapshotCounts, snapshotFailureLabel } from './livePriceSnapshot';
import { publicCatalogue } from '../lib/publicCatalogue';
import { convertWorkerSearchProduct, fetchDiscoveredCatalogue, loadDiscoveredProductsLocally } from '../lib/searchEngine';

function normalizeCatalogProducts(baseProducts: Product[]): Product[] {
  return baseProducts.map((product) => {
    const normalizedOffers = product.storeOffers.map((offer) => {
      const cleanOfferPrice = sanitizePrice(offer.price) ?? 0;
      const purchaseUrl = sanitizeExternalUrl(offer.purchaseUrl) ?? offer.purchaseUrl;
      const direct = isDirectProductUrl(purchaseUrl);
      const verified = Boolean(
        direct &&
        offer.matchClassification === 'verified_match' &&
        (offer.verificationStatus === 'verified_live' || offer.sourceType === 'verified_live')
      );
      const normalized: RetailerOffer = {
        ...offer,
        price: cleanOfferPrice,
        sourceType: offer.sourceType ?? 'demo',
        verificationStatus: verified ? 'verified_live' : offer.verificationStatus === 'verified_live' ? 'cached_live' : offer.verificationStatus,
        matchClassification: offer.matchClassification === 'incompatible_mismatch' ? 'incompatible_mismatch' : verified ? 'verified_match' : 'possible_match',
        lastUpdated: toIsoOrNull(offer.lastUpdated) ?? undefined,
        purchaseUrl,
        isLowestPrice: false,
        totalCost: null,
      };
      normalized.totalCost = verifiedOfferTotal(normalized);
      return normalized;
    });
    const verifiedOffer = getVerifiedLowestOffer(normalizedOffers);
    const validPrice = verifiedOffer ? sanitizePrice(verifiedOffer.price) ?? 0 : 0;
    const unitCalc = computePricePerUnit(validPrice, product.quantity);
    const dealTag = verifiedOffer
      ? product.dealTag?.replace(/\s*•\s*Lowest in 30 Days/i, '').trim() || undefined
      : undefined;
    return {
      ...product,
      barcode: extractGtinFromProduct(product),
      price: validPrice,
      cataloguePrice: sanitizePrice(product.cataloguePrice) ?? sanitizePrice(product.price) ?? undefined,
      originalPrice: verifiedOffer?.originalPrice,
      costPerUnit: unitCalc?.formatted,
      dealTag,
      isBestDeal: Boolean(verifiedOffer && product.isBestDeal),
      verifiedMatchLabel: verifiedOffer ? product.verifiedMatchLabel : undefined,
      priceStatus: verifiedOffer ? 'live' : 'unavailable',
      storeOffers: normalizedOffers.map((offer) => ({
        ...offer,
        isLowestPrice: Boolean(verifiedOffer && offer.storeId === verifiedOffer.storeId),
      })),
    };
  });
}

export function PriceProvider({ children }: { children: ReactNode }) {
  const [products, setProducts] = useState<Product[]>(() =>
    publicCatalogue(normalizeCatalogProducts([...PRODUCTS_DATA, ...DISCOVERY_PRODUCTS]))
  );
  const [liveUpdatedLabel, setLiveUpdatedLabel] = useState<string | undefined>(undefined);
  const [isLiveLoaded, setIsLiveLoaded] = useState<boolean>(false);
  const [isSyncingSnapshot, setIsSyncingSnapshot] = useState<boolean>(false);
  const [liveFeedError, setLiveFeedError] = useState<string | undefined>();
  const [liveSnapshotCounts, setLiveSnapshotCounts] = useState<ReturnType<typeof snapshotCounts>>();
  const [observationVersion, setObservationVersion] = useState<number>(0);

  const syncLocalSnapshot = useCallback(async (): Promise<boolean> => {
    setIsSyncingSnapshot(true);
    try {
      await ensureLocalDatabaseSeeded();
      const url = livePriceSnapshotUrl(import.meta.env.BASE_URL || '/');

      const response = await fetch(url, { cache: 'no-cache' });
      if (!response.ok) throw new Error('snapshot request failed');

      const data = await response.json();
      if (!data || !data.products || typeof data.products !== 'object') throw new Error('invalid snapshot');

      const parsedSnapshotDate = parseValidDate(data.updatedAt || data.updatedLabel);
      const snapshotIso = parsedSnapshotDate ? parsedSnapshotDate.toISOString() : null;
      const freshSnapshot = isFreshSnapshot(snapshotIso);
      setLiveSnapshotCounts(snapshotCounts(data));
      const formattedUpdatedLabel: string | undefined =
        parsedSnapshotDate ? data.updatedLabel || snapshotIso || undefined : undefined;

      const importedObs: LocalPriceObservation[] = [];

      const nextProducts = normalizeCatalogProducts([...PRODUCTS_DATA, ...DISCOVERY_PRODUCTS]).map((product) => {
          const liveEntry = data.products[product.id];
          if (!liveEntry) return product;

          const liveOffersMap: Record<string, Record<string, unknown>> = {};
          if (Array.isArray(liveEntry.offers)) {
            for (const off of liveEntry.offers) {
              if (off && off.storeId) {
                liveOffersMap[String(off.storeId).toLowerCase()] = off;
              }
            }
          }

          if (Object.keys(liveOffersMap).length === 0) return product;

          const updatedOffers: RetailerOffer[] = [...product.storeOffers];
          for (const [snapshotStoreId, match] of Object.entries(liveOffersMap)) {
            const existingOffer = updatedOffers.find(o => o.storeId.toLowerCase() === snapshotStoreId) ?? {
              storeId: snapshotStoreId,
              storeName: String(match.storeName || 'Retailer'),
              price: 0,
              shippingFee: null,
              deliveryDays: 'Check retailer',
              inStock: false,
              purchaseUrl: '',
              sourceType: 'demo' as const,
            };

            const matchPrice = sanitizePrice(match.price);
            const rawUrl =
              sanitizeExternalUrl(match.resolvedUrl) ??
              sanitizeExternalUrl(match.purchaseUrl);

            // Strict Phase 4 match validation: reject cross-brand or mismatched product URLs (e.g., Hyphen on Dot & Key)
            const snapshotQuantity = String(match.matchedVariant || match.quantity || match.variant || '');
            const matchResult = evaluateProductMatch(product, {
              productId: liveEntry.productId ? String(liveEntry.productId) : undefined,
              brand: liveEntry.brand ? String(liveEntry.brand) : undefined,
              name: String(match.productTitle || match.matchedTitle || liveEntry.productName || ''),
              quantity: snapshotQuantity,
              url: rawUrl,
            });

            if (!matchResult.compatible || matchPrice === null || !coversProductName(product.name, [liveEntry.brand, match.productTitle || match.matchedTitle || liveEntry.productName, match.productEvidence || ''].join(' '))) {
              continue;
            }

            // A stale snapshot must not erase the catalogue: recorded offers
            // become cached/imported_historical below and stay public with a
            // last-checked label (see getPublicVerifiedOffer, 30-day window).
            const isRecorded = (match.sourceType === 'live' || match.sourceType === 'cached')
              && (!match.status || match.status === 'success' || (match.sourceType === 'cached' && match.status === 'cached')) && isDirectProductUrl(rawUrl);

            if (!isRecorded) {
              continue;
            }

            const mrp = sanitizePrice(match.originalPrice) ?? undefined;
            const inStock =
              match.inStock === true;
            const observedAt = toIsoOrNull(match.lastCheckedAt || match.lastUpdated || snapshotIso);
            const live = freshSnapshot && isFreshSnapshot(observedAt) && match.sourceType === 'live';
            const importedOffer: RetailerOffer = {
              ...existingOffer,
              storeName: String(match.storeName || existingOffer.storeName),
              price: matchPrice,
              title: typeof match.matchedTitle === 'string' ? match.matchedTitle : existingOffer.title,
              variant: typeof match.matchedVariant === 'string' ? match.matchedVariant : existingOffer.variant,
              shippingFee: null,
              isShippingDisclosed: false,
              couponDiscount: undefined,
              originalPrice: mrp,
              inStock,
              stockStatus: inStock ? 'In Stock' : 'Out of Stock',
              purchaseUrl: rawUrl ?? existingOffer.purchaseUrl,
              lastUpdated: observedAt ?? undefined,
              sourceType: live ? 'verified_live' : 'cached',
              verificationStatus: live ? 'verified_live' : 'imported_historical',
              // The exact-variant match was verified when scraped, fresh or not.
              matchClassification: 'verified_match',
              evidence: 'product_page',
              totalCost: null,
              isLowestPrice: false,
            };
            const currentIndex = updatedOffers.findIndex(o => o.storeId.toLowerCase() === snapshotStoreId);
            if (currentIndex >= 0) updatedOffers[currentIndex] = importedOffer;
            else updatedOffers.push(importedOffer);
          }

          const accepted = acceptedPriceRows(updatedOffers);
          for (const o of accepted.filter(o => o.verificationStatus === 'imported_historical' && o.lastUpdated)) {
            importedObs.push({ id: ['snap', product.id, o.storeId].join('-'), productId: product.id,
              retailer: o.storeName, observedPrice: o.price, originalMrp: o.originalPrice ?? null,
              currency: 'INR', observedAt: o.lastUpdated!, sourceType: 'imported_historical', verificationStatus: 'imported',
              availability: 'unknown', variant: product.quantity, url: o.purchaseUrl });
          }
          const inStockOffers = accepted.filter(isVerifiedLiveOffer);
          const lowestOffer =
            inStockOffers.length > 0
              ? inStockOffers.reduce((min, o) => ((o.totalCost ?? o.price) < (min.totalCost ?? min.price) ? o : min), inStockOffers[0])
              : null;

          const finalOffers = updatedOffers.filter(o => o.sourceType === 'demo' || accepted.includes(o)).map((o) => ({
            ...o,
            isLowestPrice: lowestOffer ? o.storeId === lowestOffer.storeId : false,
          }));

          const lowestPrice = lowestOffer ? lowestOffer.price : product.price;
          const unitCalc = computePricePerUnit(lowestPrice, product.quantity);

          return {
            ...product,
            price: lowestPrice,
            costPerUnit: unitCalc?.formatted ?? product.costPerUnit,
            storeOffers: finalOffers,
          };
        });
      setProducts(current => {
        // The public list is filtered and may already contain Worker discoveries.
        const previous = new Map(current.map(p => [p.id, p]));
        const merged = nextProducts.map(product => {
          const latest = previous.get(product.id);
          previous.delete(product.id);
          if (!latest || !latest.storeOffers.some(o => o.sourceType === 'verified_live')) return product;
          const stores = new Map(product.storeOffers.map(o => [o.storeId, o]));
          for (const offer of latest.storeOffers.filter(o => o.sourceType === 'verified_live')) {
            stores.set(offer.storeId, preferRetailerObservation(stores.get(offer.storeId), offer));
          }
          return { ...latest, storeOffers: [...stores.values()] };
        });
        const shelf = publicCatalogue(merged);
        const identity = (p: Product) => [p.brand, p.name, p.quantity].join('|').toLowerCase();
        const seen = new Set(shelf.map(identity));
        return [...shelf, ...publicCatalogue([...previous.values()]).filter(p => !seen.has(identity(p)))];
      });

      if (importedObs.length > 0) {
        try {
          await db.priceObservations.bulkPut(importedObs);
        } catch {
          // Non-blocking IndexedDB write
        }
      }

      if (formattedUpdatedLabel) {
        setLiveUpdatedLabel(freshSnapshot ? formattedUpdatedLabel : `Stale snapshot · ${formattedUpdatedLabel}`);
      }
      setLiveFeedError(undefined);
      setIsLiveLoaded(true);
      setObservationVersion((v) => v + 1);
      return true;
    } catch {
      setLiveFeedError(snapshotFailureLabel());
      return false;
    } finally {
      setIsSyncingSnapshot(false);
    }
  }, []);

  useEffect(() => { void syncLocalSnapshot(); }, [syncLocalSnapshot]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const mergeDiscovered = (incoming: Product[]) => {
      const valid = publicCatalogue(incoming);
      if (!valid.length || !active) return;
      setProducts((prev) => {
        const seen = new Set(prev.map((p) => `${p.brand}|${p.name}|${p.quantity}`.toLowerCase()));
        const additions = valid.filter((p) => {
          const key = `${p.brand}|${p.name}|${p.quantity}`.toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        return additions.length ? [...prev, ...additions] : prev;
      });
    };
    mergeDiscovered(loadDiscoveredProductsLocally());
    void fetchDiscoveredCatalogue({ signal: controller.signal })
      .then((rows) => mergeDiscovered(rows.map(convertWorkerSearchProduct)))
      .catch(() => {});
    return () => { active = false; controller.abort(); };
  }, []);

  const recordObservation = useCallback(
    async (input: {
      productId: string;
      retailer: string;
      observedPrice: number;
      originalMrp?: number | null;
      note?: string;
    }) => {
      const result = await addUserPriceObservation({
        ...input,
        availability: 'in_stock',
        sourceType: 'user_entered',
      });
      if (result.success && result.observation) {
        setObservationVersion((v) => v + 1);
      }
      return { success: result.success, error: result.error };
    },
    []
  );

  const recordVerifiedOffers = useCallback(async (productId: string, offers: RetailerOffer[]) => {
    const verifiedOffers = offers.filter(isVerifiedLiveOffer);
    if (!offers.length) return;
    const observations: LocalPriceObservation[] = verifiedOffers.map((offer) => ({
      id: `live-${productId}-${offer.storeId}-${toIsoOrNull(offer.lastUpdated) || 'current'}`,
      productId,
      retailer: offer.storeName,
      observedPrice: sanitizePrice(offer.price),
      originalMrp: sanitizePrice(offer.originalPrice),
      currency: 'INR',
      observedAt: toIsoOrNull(offer.lastUpdated) || new Date().toISOString(),
      sourceType: 'verified_retailer',
      verificationStatus: 'verified',
      availability: 'in_stock',
      url: sanitizeExternalUrl(offer.purchaseUrl),
    }));
    try {
      await db.priceObservations.bulkPut(observations);
    } catch {
      // Product state below still reflects the verified live sync for this session.
    }
    setProducts((prev) => prev.map((product) => {
      if (product.id !== productId) return product;
      const byStore = new Map(product.storeOffers.map((offer) => [offer.storeId, offer]));
      for (const offer of offers) byStore.set(offer.storeId, preferRetailerObservation(byStore.get(offer.storeId), offer));
      const mergedOffers = [...byStore.values()];
      const lowest = getVerifiedLowestOffer(mergedOffers);
      return {
        ...product,
        price: lowest ? sanitizePrice(lowest.price) ?? 0 : 0,
        originalPrice: lowest?.originalPrice,
        priceStatus: lowest ? 'live' : 'unavailable',
        liveCheckedAt: lowest?.lastUpdated,
        dealTag: product.dealTag?.replace(/\s*•\s*Lowest in 30 Days/i, '').trim() || undefined,
        storeOffers: mergedOffers.map((offer) => ({
          ...offer,
          isLowestPrice: Boolean(lowest && offer.storeId === lowest.storeId),
        })),
      };
    }));
    setObservationVersion((v) => v + 1);
  }, []);

  return (
    <PriceContext.Provider
      value={{
        products,
        liveUpdatedLabel,
        isLiveLoaded,
        isSyncingSnapshot,
        liveFeedError,
        liveSnapshotCounts,
        observationVersion,
        syncLocalSnapshot,
        recordObservation,
        recordVerifiedOffers,
      }}
    >
      {children}
    </PriceContext.Provider>
  );
}



