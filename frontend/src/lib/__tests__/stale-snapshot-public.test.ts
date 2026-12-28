import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import snapshot from '../../../public/data/live-prices.json';
import { PRODUCTS_DATA } from '../../data/products';
import type { Product, RetailerOffer } from '../../types';
import { publicCatalogue } from '../publicCatalogue';
import { getPublicVerifiedOffer, getVerifiedLowestOffer, isVerifiedLiveOffer } from '../validation';

/**
 * Regression: on 25 Dec 2026 the live catalogue dropped to 0 products
 * because the 24h freshness gate hid every once-verified offer once the
 * snapshot aged past a day. A stale-but-verified offer must stay public
 * (labelled last-checked, never live) for up to 30 days.
 *
 * Offers below mirror exactly what PriceContext imports from the real
 * snapshot when it is stale: cached / imported_historical, keeping
 * verified_match + product_page evidence from scrape time.
 */
function staleSnapshotProducts(): Product[] {
  const entries = snapshot.products as Record<string, {
    offers?: Array<Record<string, unknown>>;
  }>;
  return PRODUCTS_DATA.map((product) => {
    const offers = (entries[product.id]?.offers ?? [])
      .filter((o) => o.sourceType === 'live' && o.status === 'success')
      .map((o): RetailerOffer => ({
        storeId: String(o.storeId),
        storeName: String(o.storeName),
        price: Number(o.price),
        originalPrice: Number(o.originalPrice),
        shippingFee: null,
        isShippingDisclosed: false,
        deliveryDays: 'Check retailer',
        inStock: o.inStock === true,
        stockStatus: o.inStock === true ? 'In Stock' : 'Out of Stock',
        purchaseUrl: String(o.resolvedUrl || o.purchaseUrl),
        title: typeof o.matchedTitle === 'string' ? o.matchedTitle : undefined,
        variant: typeof o.matchedVariant === 'string' ? o.matchedVariant : undefined,
        lastUpdated: String(o.lastCheckedAt),
        sourceType: 'cached',
        verificationStatus: 'imported_historical',
        matchClassification: 'verified_match',
        evidence: 'product_page',
        totalCost: null,
        isLowestPrice: false,
      }));
    return { ...product, storeOffers: offers };
  });
}

describe('stale snapshot keeps verified catalogue public', () => {
  beforeEach(() => {
    // Snapshot updated 2026-12-24T09:00:15Z; three days later it is stale
    // for the 24h live gate but well inside the 30-day public window.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T09:00:15Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('keeps the 15 verified products public and sunscreen returns 4', () => {
    const publicProducts = publicCatalogue(staleSnapshotProducts());
    const ids = publicProducts.map((p) => p.id);
    // The 15 from 24 Dec plus prod-10 (Sebamed), which the same 24h gate
    // had already hidden earlier because its check was from 22 Dec.
    expect(ids).toEqual(['prod-03', 'prod-10', 'prod-11', 'prod-22',
      'prod-32', 'prod-33', 'prod-34', 'prod-35', 'prod-36', 'prod-37',
      'prod-38', 'prod-39', 'prod-40', 'prod-41', 'prod-42', 'prod-43']);
    // prod-14 stays out: its image does not prove the exact NW22 shade.
    expect(ids).not.toContain('prod-14');
    const sunscreens = publicProducts.filter(
      (p) => p.subcategory.toLocaleLowerCase() === 'sunscreen',
    );
    expect(sunscreens.map((p) => p.id).sort())
      .toEqual(['prod-32', 'prod-34', 'prod-35', 'prod-43']);
  });

  it('stale offers are public but never claimed live', () => {
    const products = staleSnapshotProducts();
    const prod03 = products.find((p) => p.id === 'prod-03')!;
    const offer = getPublicVerifiedOffer(prod03.storeOffers);
    expect(offer?.price).toBe(569);
    expect(offer?.originalPrice).toBe(599);
    expect(offer?.inStock).toBe(true);
    expect(isVerifiedLiveOffer(offer!)).toBe(false);
    expect(getVerifiedLowestOffer(prod03.storeOffers)).toBeUndefined();

    const prod32 = products.find((p) => p.id === 'prod-32')!;
    expect(getPublicVerifiedOffer(prod32.storeOffers)?.price).toBe(491.5);
    const prod11 = products.find((p) => p.id === 'prod-11')!;
    const plum = getPublicVerifiedOffer(prod11.storeOffers);
    expect(plum?.price).toBe(378);
    expect(plum?.originalPrice).toBe(420);
  });

  it('offers older than 30 days leave the public catalogue', () => {
    vi.setSystemTime(new Date('2027-02-01T09:00:15Z'));
    expect(publicCatalogue(staleSnapshotProducts())).toEqual([]);
  });
});
