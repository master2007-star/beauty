import { describe, expect, it } from 'vitest';
import { detectFakeDiscount } from '../fakeDiscountDetector';
import type { RetailerOffer } from '../../types';

const offer = (storeId: string, price: number, originalPrice?: number): RetailerOffer => ({
  storeId, storeName: storeId, price, originalPrice, shippingFee: null,
  deliveryDays: '', inStock: true, purchaseUrl: '',
});

describe('detectFakeDiscount', () => {
  it('flags an inflated MRP when selling price tracks other retailers', () => {
    const result = detectFakeDiscount([
      offer('A', 900, 2000), offer('B', 950, 1000), offer('C', 980, 1050),
    ]);
    expect(result?.kind).toBe('inflated_mrp');
    expect(result?.peerPrice).toBe(965);
    expect(result?.explanation).toContain('₹2,000');
  });

  it('does not flag a plausible genuine discount', () => {
    expect(detectFakeDiscount([
      offer('A', 800, 1000), offer('B', 950, 1000), offer('C', 980, 1000),
    ])).toBeNull();
  });

  it('does not flag one retailer without cross-retailer evidence', () => {
    expect(detectFakeDiscount([offer('A', 500, 2000)])).toBeNull();
    expect(detectFakeDiscount([offer('A', 500, 2000), offer('B', 510, 600)])).toBeNull();
  });

  it('ignores zero MRP, non-discounts, and offers priced above their MRP', () => {
    expect(detectFakeDiscount([offer('A', 0, 0), offer('B', 950, 1000), offer('C', 980, 1050)])).toBeNull();
    expect(detectFakeDiscount([offer('A', 1100, 1000), offer('B', 950, 1000), offer('C', 980, 1050)])).toBeNull();
    expect(detectFakeDiscount([offer('A', 900, 0), offer('B', 950, 1000), offer('C', 980, 1050)])).toBeNull();
  });

  it('uses unrounded peer math for classification while rounding only displayed currency', () => {
    const result = detectFakeDiscount([offer('A', 900.2, 2000), offer('B', 950.2), offer('C', 980.2)]);
    expect(result?.peerPrice).toBeCloseTo(965.2);
    expect(result?.explanation).toContain('₹900');
  });
});
