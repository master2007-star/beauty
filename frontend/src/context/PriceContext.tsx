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
  parseValidDate,
  sanitizeExternalUrl,
  sanitizePrice,
  toIsoOrNull,
} from '../lib/validation';
import type { LocalPriceObservation, Product, RetailerOffer } from '../types';
import { PriceContext } from './priceContextValue';

function normalizeCatalogProducts(baseProducts: Product[]): Product[] {
  return baseProducts.map((product) => {
    const validPrice = sanitizePrice(product.price) ?? 0;
    const unitCalc = computePricePerUnit(validPrice, product.quantity);
    return {
      ...product,
      barcode: extractGtinFromProduct(product),
      price: validPrice,
      costPerUnit: unitCalc?.formatted ?? product.costPerUnit,
      storeOffers: product.storeOffers.map((offer) => {
        const cleanOfferPrice = sanitizePrice(offer.price) ?? 0;
        return {
          ...offer,
          price: cleanOfferPrice,
          sourceType: offer.sourceType ?? 'demo',
          lastUpdated: toIsoOrNull(offer.lastUpdated) ?? undefined,
          purchaseUrl: sanitizeExternalUrl(offer.purchaseUrl) ?? offer.purchaseUrl,
        };
      }),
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
              (match.sourceType === 'live' || match.sourceType === 'cached') &&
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
              // Never falsely label static JSON snapshots as live retailer feeds; mark as cached/imported
              sourceType: 'cached' as const,
              matchClassification: 'verified_match',
              totalCost,
              isLowestPrice: false,
            };
          });

          const inStockOffers = updatedOffers.filter(
            (o) => o.inStock && sanitizePrice(o.price) !== null && o.matchClassification === 'verified_match'
          );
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
      }}
    >
      {children}
    </PriceContext.Provider>
  );
}
