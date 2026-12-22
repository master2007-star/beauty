import { describe, expect, it } from 'vitest';
import { calculateEffectivePrice, filterCouponOffers, type CouponOffer } from '../couponOffers';

const offers: CouponOffer[] = [
  { id: 'a', retailer: 'Nykaa', category: 'Serums', product: 'Test serum', code: 'FROM_DATA', url: 'https://nykaa.com/p', source: 'Catalogue demo data', checkedAt: '1 Nov 2026' },
  { id: 'b', retailer: 'Tira', category: 'Sunscreen', product: 'Sun cream', terms: 'Flat ₹50 off', expiry: '2020-01-01', url: 'https://tira.com/p', source: 'Catalogue unverified data' },
];

describe('coupon aggregation helpers', () => {
  it('filters expired offers and supports retailer, category and text filters', () => {
    expect(filterCouponOffers(offers, { now: new Date('2026-12-22') }).map(o => o.id)).toEqual(['a']);
    expect(filterCouponOffers(offers, { retailer: 'Nykaa', category: 'Serums', query: 'test', now: new Date('2026-12-22') })).toHaveLength(1);
  });
  it('calculates percentage and flat effective price without exceeding zero', () => {
    expect(calculateEffectivePrice(200, { kind: 'percent', value: 10 })).toBe(180);
    expect(calculateEffectivePrice(200, { kind: 'flat', value: 250 })).toBe(0);
  });
  it('supports an offer without a code', () => {
    const [offer] = filterCouponOffers(offers, { retailer: 'Tira', now: new Date('2019-01-01') });
    expect(offer.code).toBeUndefined();
    expect(offer.terms).toContain('₹50');
  });
});
