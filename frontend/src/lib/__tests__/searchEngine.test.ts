import { describe, expect, it } from 'vitest';
import { cachedObservations } from '../searchEngine';
import { isVerifiedRetailerObservation } from '../validation';
import type { RetailerOffer } from '../../types';

const biddanoOffer = (overrides: Partial<RetailerOffer> = {}): RetailerOffer => ({
  storeId: 'biddano',
  storeName: 'Biddano',
  title: 'Sebamed Clear Face Cleansing Foam 150 Ml',
  variant: 'Sebamed Clear Face Cleansing Foam 150 Ml',
  price: 625.89,
  originalPrice: 799,
  shippingFee: null,
  deliveryDays: 'Check retailer',
  inStock: true,
  stockStatus: 'In Stock',
  purchaseUrl: 'https://biddano.com/marketplace/product/37f9c0b4-ddc6-4cad-915d-466dd7d41209',
  sourceType: 'verified_live',
  verificationStatus: 'verified_live',
  matchClassification: 'verified_match',
  evidence: 'product_page',
  lastUpdated: new Date().toISOString(),
  ...overrides,
});

describe('cached observation classification', () => {
  it('preserves a fresh verified snapshot offer when the worker result is historical-only', () => {
    const [offer] = cachedObservations([biddanoOffer()]);
    expect(offer).toMatchObject({
      sourceType: 'verified_live',
      verificationStatus: 'verified_live',
      matchClassification: 'verified_match',
      inStock: true,
      originalPrice: 799,
      purchaseUrl: 'https://biddano.com/marketplace/product/37f9c0b4-ddc6-4cad-915d-466dd7d41209',
    });
    expect(isVerifiedRetailerObservation(offer)).toBe(true);
  });

  it('continues to label stale verified rows as cached historical observations', () => {
    const [offer] = cachedObservations([biddanoOffer({ lastUpdated: '2020-01-01T00:00:00.000Z' })]);
    expect(offer.sourceType).toBe('cached');
    expect(offer.verificationStatus).toBe('cached_live');
    expect(isVerifiedRetailerObservation(offer)).toBe(false);
  });
});
