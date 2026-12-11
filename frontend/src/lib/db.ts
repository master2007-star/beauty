import Dexie, { type Table } from 'dexie';
import { PRODUCTS_DATA } from '../data/products';
import type {
  LocalPriceObservation,
  LocalWishlistRecord,
  PriceAlertNotification,
  Product,
} from '../types';
import {
  classifySourceType,
  extractGtinFromProduct,
  normalizeAvailability,
  PriceObservationSchema,
  sanitizeExternalUrl,
  sanitizePrice,
  toIsoOrNull,
  WishlistItemSchema,
} from './validation';

const DB_SEED_KEY = 'pricewise_dexie_seed_v1';

class PriceWiseBeautyDB extends Dexie {
  products!: Table<Product, string>;
  priceObservations!: Table<LocalPriceObservation, string>;
  wishlist!: Table<LocalWishlistRecord, string>;
  alerts!: Table<PriceAlertNotification, string>;

  constructor() {
    super('PriceWiseBeautyDB');
    this.version(1).stores({
      products: 'id, slug, barcode, brand, category, subcategory',
      priceObservations: 'id, productId, retailer, observedAt, sourceType',
      wishlist: 'productId, addedAt, alertEnabled',
      alerts: 'id, productId, alertType, isRead',
    });
  }
}

export const db = new PriceWiseBeautyDB();

export function buildSeedObservations(products: Product[]): LocalPriceObservation[] {
  const observations: LocalPriceObservation[] = [];

  for (const product of products) {
    // 1. Seed authentic static priceHistory observations (labeled imported_historical)
    if (Array.isArray(product.priceHistory)) {
      product.priceHistory.forEach((point, idx) => {
        const price = sanitizePrice(point.price);
        const isoDate = toIsoOrNull(point.date);
        if (price === null || !isoDate) return;

        observations.push({
          id: `seed-hist-${product.id}-${idx}`,
          productId: product.id,
          retailer: point.store,
          observedPrice: price,
          originalMrp: sanitizePrice(product.originalPrice),
          currency: 'INR',
          observedAt: isoDate,
          sourceType: 'imported_historical',
          verificationStatus: 'imported',
          availability: 'unknown',
          variant: point.variant ?? product.quantity,
          url: null,
        });
      });
    }

    // 2. Seed current catalog offer baselines strictly labeled by genuine provenance (sample_demo / imported_historical)
    product.storeOffers.forEach((offer) => {
      const price = sanitizePrice(offer.price);
      const mrp = sanitizePrice(offer.originalPrice ?? product.originalPrice);
      const isoDate = toIsoOrNull(offer.lastUpdated);
      const { sourceType, verificationStatus } = classifySourceType(offer.sourceType);
      const { status: availability } = normalizeAvailability(offer.inStock, offer.stockStatus);

      observations.push({
        id: `seed-offer-${product.id}-${offer.storeId}`,
        productId: product.id,
        retailer: offer.storeName,
        observedPrice: price,
        originalMrp: mrp,
        currency: 'INR',
        observedAt: isoDate,
        sourceType,
        verificationStatus,
        availability,
        variant: product.quantity,
        url: sanitizeExternalUrl(offer.purchaseUrl),
      });
    });
  }

  return observations;
}

let initPromise: Promise<void> | null = null;

export async function ensureLocalDatabaseSeeded(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const alreadySeeded =
        typeof localStorage !== 'undefined' && localStorage.getItem(DB_SEED_KEY) === '1';
      const existingProductCount = await db.products.count();

      if (!alreadySeeded || existingProductCount === 0) {
        const normalizedProducts: Product[] = PRODUCTS_DATA.map((p) => ({
          ...p,
          barcode: extractGtinFromProduct(p),
        }));

        await db.products.bulkPut(normalizedProducts);

        const obsCount = await db.priceObservations.count();
        if (obsCount === 0) {
          const seedObs = buildSeedObservations(normalizedProducts);
          await db.priceObservations.bulkPut(seedObs);
        }

        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(DB_SEED_KEY, '1');
        }
      }
    } catch {
      // IndexedDB unavailable in private mode or constrained environment; callers gracefully read in-memory fallback.
    }
  })();

  return initPromise;
}

export async function getProductObservations(productId: string): Promise<LocalPriceObservation[]> {
  try {
    await ensureLocalDatabaseSeeded();
    return await db.priceObservations.where('productId').equals(productId).toArray();
  } catch {
    const product = PRODUCTS_DATA.find((p) => p.id === productId);
    return product ? buildSeedObservations([product]) : [];
  }
}

export async function addUserPriceObservation(input: {
  productId: string;
  retailer: string;
  observedPrice: number;
  originalMrp?: number | null;
  variant?: string;
  url?: string | null;
  note?: string;
  availability?: LocalPriceObservation['availability'];
  sourceType?: LocalPriceObservation['sourceType'];
}): Promise<{ success: boolean; observation?: LocalPriceObservation; error?: string }> {
  const cleanPrice = sanitizePrice(input.observedPrice);
  if (cleanPrice === null) {
    return { success: false, error: 'Price must be a valid positive INR amount.' };
  }

  const sourceType = input.sourceType ?? 'user_entered';
  const verificationStatus =
    sourceType === 'verified_retailer'
      ? 'verified'
      : sourceType === 'imported_historical'
        ? 'imported'
        : 'self_reported';

  const record: LocalPriceObservation = {
    id: `obs-${input.productId}-${Date.now()}`,
    productId: input.productId,
    retailer: input.retailer.trim() || 'Manual Entry',
    observedPrice: cleanPrice,
    originalMrp: sanitizePrice(input.originalMrp),
    currency: 'INR',
    observedAt: new Date().toISOString(),
    sourceType,
    verificationStatus,
    availability: input.availability ?? 'unknown',
    variant: input.variant,
    url: sanitizeExternalUrl(input.url),
    note: input.note?.trim() || undefined,
  };

  const parsed = PriceObservationSchema.safeParse(record);
  if (!parsed.success) {
    return { success: false, error: 'Observation failed validation.' };
  }

  try {
    await ensureLocalDatabaseSeeded();
    await db.priceObservations.put(parsed.data as LocalPriceObservation);
  } catch {
    // Allow UI state update even when IndexedDB write is blocked
  }

  return { success: true, observation: parsed.data as LocalPriceObservation };
}

export async function getLocalWishlistRecords(): Promise<LocalWishlistRecord[]> {
  try {
    await ensureLocalDatabaseSeeded();
    return await db.wishlist.toArray();
  } catch {
    return [];
  }
}

export async function upsertLocalWishlistRecord(record: LocalWishlistRecord): Promise<void> {
  const parsed = WishlistItemSchema.safeParse(record);
  if (!parsed.success) return;
  try {
    await ensureLocalDatabaseSeeded();
    await db.wishlist.put(parsed.data as LocalWishlistRecord);
  } catch {
    // Non-blocking fallback
  }
}

export async function removeLocalWishlistRecord(productId: string): Promise<void> {
  try {
    await ensureLocalDatabaseSeeded();
    await db.wishlist.delete(productId);
  } catch {
    // Non-blocking fallback
  }
}

export async function clearLocalWishlistRecords(): Promise<void> {
  try {
    await ensureLocalDatabaseSeeded();
    await db.wishlist.clear();
  } catch {
    // Non-blocking fallback
  }
}
