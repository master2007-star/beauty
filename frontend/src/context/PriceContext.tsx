import {
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { PRODUCTS_DATA } from '../data/products';
import {
  addUserPriceObservation,
  db,
  ensureLocalDatabaseSeeded,
} from '../lib/db';
import { evaluateProductMatch } from '../lib/matching';
import {
  computePricePerUnit,
  extractGtinFromProduct,
  getVerifiedLowestOffer,
  isDirectProductUrl,
  isVerifiedLiveOffer,
  parseValidDate,
  sanitizeExternalUrl,
  sanitizePrice,
  toIsoOrNull,
  verifiedOfferTotal,
} from '../lib/validation';
import type { LocalPriceObservation, Product, RetailerOffer } from '../types';
import { PriceContext } from './priceContextValue';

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
    normalizeCatalogProducts(PRODUCTS_DATA)
  );
  const [liveUpdatedLabel, setLiveUpdatedLabel] = useState<string | undefined>(undefined);
  const [isLiveLoaded, setIsLiveLoaded] = useState<boolean>(false);
  const [isSyncingSnapshot, setIsSyncingSnapshot] = useState<boolean>(false);
  const [observationVersion, setObservationVersion] = useState<number>(0);

  const syncLocalSnapshot = useCallback(async (): Promise<boolean> => {
    setIsSyncingSnapshot(true);
    try {
      await ensureLocalDatabaseSeeded();
      const baseUrl = import.meta.env.BASE_URL || '/';
      const cleanBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
      const url = `${cleanBase}data/live-prices.json?t=${Math.floor(Date.now() / 300000)}`;

      const response = await fetch(url);
      if (!response.ok) return false;

      const data = await response.json();
      if (!data || !data.products || typeof data.products !== 'object') return false;

      const parsedSnapshotDate = parseValidDate(data.updatedAt || data.updatedLabel);
      const snapshotIso = parsedSnapshotDate ? parsedSnapshotDate.toISOString() : null;
      const formattedUpdatedLabel: string | undefined =
        parsedSnapshotDate ? data.updatedLabel || snapshotIso || undefined : undefined;

      const importedObs: LocalPriceObservation[] = [];

      setProducts((currentProducts) =>
        currentProducts.map((product) => {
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

          const updatedOffers: RetailerOffer[] = product.storeOffers.map((existingOffer) => {
            const match = liveOffersMap[existingOffer.storeId.toLowerCase()];
            if (!match) return existingOffer;

            const matchPrice = sanitizePrice(match.price);
            const rawUrl =
              sanitizeExternalUrl(match.resolvedUrl) ??
              sanitizeExternalUrl(match.purchaseUrl) ??
              sanitizeExternalUrl(existingOffer.purchaseUrl);

            // Strict Phase 4 match validation: reject cross-brand or mismatched product URLs (e.g., Hyphen on Dot & Key)
            const snapshotQuantity = String(match.quantity || match.variant || product.quantity);
            const matchResult = evaluateProductMatch(product, {
              productId: liveEntry.productId ? String(liveEntry.productId) : undefined,
              brand: liveEntry.brand ? String(liveEntry.brand) : undefined,
              name: String(match.productTitle || liveEntry.productName || ''),
              quantity: snapshotQuantity,
              url: rawUrl,
            });

            if (!matchResult.compatible || matchPrice === null) {
              return {
                ...existingOffer,
                sourceType: 'demo' as const,
                matchClassification: !matchResult.compatible
                  ? ('incompatible_mismatch' as const)
                  : existingOffer.matchClassification,
                lastUpdated: undefined,
              };
            }

            const isSnapshotVerified =
              match.sourceType === 'live' &&
              isDirectProductUrl(rawUrl) &&
              matchResult.verdict === 'verified_match';

            if (!isSnapshotVerified) {
              return {
                ...existingOffer,
                sourceType: 'demo' as const,
                matchClassification: matchResult.verdict === 'possible_match' ? ('possible_match' as const) : existingOffer.matchClassification,
                lastUpdated: undefined,
              };
            }

            const mrp = sanitizePrice(match.originalPrice) ?? existingOffer.originalPrice;
            const inStock =
              typeof match.inStock === 'boolean' ? match.inStock : existingOffer.inStock;
            const shipping = existingOffer.shippingFee ?? 0;
            const couponDiscount = existingOffer.couponDiscount ?? 0;
            const totalCost = Math.max(0, matchPrice + shipping - couponDiscount);

            importedObs.push({
              id: `snap-${product.id}-${existingOffer.storeId}`,
              productId: product.id,
              retailer: existingOffer.storeName,
              observedPrice: matchPrice,
              originalMrp: mrp ?? null,
              currency: 'INR',
              observedAt: snapshotIso,
              sourceType: 'imported_historical',
              verificationStatus: 'imported',
              availability: inStock ? 'in_stock' : 'out_of_stock',
              variant: product.quantity,
              url: rawUrl,
            });

            return {
              ...existingOffer,
              price: matchPrice,
              originalPrice: mrp,
              inStock,
              stockStatus: inStock ? 'In Stock' : 'Out of Stock',
              purchaseUrl: rawUrl ?? existingOffer.purchaseUrl,
              lastUpdated: snapshotIso ?? undefined,
              // A static JSON row can only support a verified claim when it explicitly
              // carries live provenance and a direct product URL.
              sourceType: 'verified_live' as const,
              verificationStatus: 'verified_live' as const,
              matchClassification: 'verified_match',
              totalCost,
              isLowestPrice: false,
            };
          });

          const inStockOffers = updatedOffers.filter(isVerifiedLiveOffer);
          const lowestOffer =
            inStockOffers.length > 0
              ? inStockOffers.reduce((min, o) => ((o.totalCost ?? o.price) < (min.totalCost ?? min.price) ? o : min), inStockOffers[0])
              : null;

          const finalOffers = updatedOffers.map((o) => ({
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
        })
      );

      if (importedObs.length > 0) {
        try {
          await db.priceObservations.bulkPut(importedObs);
        } catch {
          // Non-blocking IndexedDB write
        }
      }

      if (formattedUpdatedLabel) {
        setLiveUpdatedLabel(formattedUpdatedLabel);
      }
      setIsLiveLoaded(true);
      setObservationVersion((v) => v + 1);
      return true;
    } catch {
      // Offline / missing snapshot — cleanly stay on validated local catalog
      return false;
    } finally {
      setIsSyncingSnapshot(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      await ensureLocalDatabaseSeeded();
      try {
        const savedUserObs = await db.priceObservations
          .where('sourceType')
          .equals('user_entered')
          .toArray();
        if (!active || savedUserObs.length === 0) return;

        setProducts((prev) =>
          prev.map((product) => {
            const productObs = savedUserObs.filter(
              (obs) => obs.productId === product.id && obs.observedPrice !== null && obs.observedPrice > 0
            );
            if (productObs.length === 0) return product;

            const validPrices = productObs
              .map((obs) => obs.observedPrice!)
              .concat(product.price > 0 ? [product.price] : []);
            const nextMin = validPrices.length ? Math.min(...validPrices) : product.price;
            const unitCalc = computePricePerUnit(nextMin, product.quantity);

            return {
              ...product,
              price: nextMin,
              costPerUnit: unitCalc?.formatted ?? product.costPerUnit,
            };
          })
        );
      } catch {
        // IndexedDB read failure leaves validated catalogue intact
      }
    })();
    return () => {
      active = false;
    };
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
        const obs = result.observation;
        setProducts((prev) =>
          prev.map((p) => {
            if (p.id !== input.productId || obs.observedPrice === null) return p;
            const nextMin = p.price > 0 ? Math.min(p.price, obs.observedPrice) : obs.observedPrice;
            const unitCalc = computePricePerUnit(nextMin, p.quantity);
            const newHistory = obs.observedAt
              ? [
                  ...(p.priceHistory ?? []),
                  {
                    date: obs.observedAt,
                    price: obs.observedPrice,
                    store: obs.retailer,
                    variant: p.quantity,
                  },
                ]
              : p.priceHistory;
            return {
              ...p,
              price: nextMin,
              costPerUnit: unitCalc?.formatted ?? p.costPerUnit,
              priceHistory: newHistory,
            };
          })
        );
        setObservationVersion((v) => v + 1);
      }
      return { success: result.success, error: result.error };
    },
    []
  );

  const recordVerifiedOffers = useCallback(async (productId: string, offers: RetailerOffer[]) => {
    const verifiedOffers = offers.filter(isVerifiedLiveOffer);
    if (!verifiedOffers.length) return;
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
      for (const offer of verifiedOffers) byStore.set(offer.storeId, offer);
      const mergedOffers = [...byStore.values()];
      const lowest = getVerifiedLowestOffer(mergedOffers);
      return {
        ...product,
        price: lowest ? sanitizePrice(lowest.price) ?? 0 : product.price,
        originalPrice: lowest?.originalPrice ?? product.originalPrice,
        priceStatus: lowest ? 'live' : product.priceStatus,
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
