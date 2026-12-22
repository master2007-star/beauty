import { describe, expect, it } from 'vitest';
import {
  computePricePerUnit,
  computeVerifiedDiscount,
  formatINR,
  formatObservationDate,
  normalizeAvailability,
  parseValidDate,
  getVerifiedLowestOffer,
  isVerifiedRetailerObservation,
  isDirectProductUrl,
  sanitizeExternalUrl,
  sanitizePrice,
} from '../validation';
import type { RetailerOffer } from '../../types';

describe('validation.ts — Price, Discount, Date & Integrity Guards', () => {
  it('accepts the Biddano marketplace PDP and Zora product PDP, not search or collection fallbacks', () => {
    expect(isDirectProductUrl('https://biddano.com/marketplace/product/37f9c0b4-ddc6-4cad-915d-466dd7d41209')).toBe(true);
    expect(isDirectProductUrl('https://zoracosmetic.com/product/mac-studio-fix-fluid-spf-15-24hr-matte-foundation-plus-oil-control-30ml/')).toBe(true);
    expect(isDirectProductUrl('https://biddano.com/search?q=sebamed')).toBe(false);
    expect(isDirectProductUrl('https://biddano.com/collections/skin-care')).toBe(false);
    expect(isDirectProductUrl('https://biddano.com/')).toBe(false);
  });
  it('sanitizes valid positive INR prices and rejects NaN, negative, zero, and null values', () => {
    expect(sanitizePrice(465)).toBe(465);
    expect(sanitizePrice('599')).toBe(599);
    expect(sanitizePrice(0)).toBeNull();
    expect(sanitizePrice(-120)).toBeNull();
    expect(sanitizePrice(Number.NaN)).toBeNull();
    expect(sanitizePrice(Number.POSITIVE_INFINITY)).toBeNull();
    expect(sanitizePrice(undefined)).toBeNull();

    expect(formatINR(465)).toBe('₹465');
    expect(formatINR(-10)).toBe('Price check pending');
    expect(formatINR(Number.NaN)).toBe('Price check pending');
  });

  it('only computes verified discounts when both price and MRP are valid and MRP > price', () => {
    expect(computeVerifiedDiscount(465, 595)).toEqual({ amount: 130, percent: 22 });
    expect(computeVerifiedDiscount(500, 500)).toBeNull();
    expect(computeVerifiedDiscount(600, 500)).toBeNull();
    expect(computeVerifiedDiscount(465, undefined)).toBeNull();
    expect(computeVerifiedDiscount(465, Number.NaN)).toBeNull();
    expect(computeVerifiedDiscount(0, 595)).toBeNull();
  });

  it('computes dynamic price per gram/ml accurately and handles invalid sizes safely', () => {
    expect(computePricePerUnit(465, '50 g')?.formatted).toBe('₹9.30 / g');
    expect(computePricePerUnit(599, '30 ml')?.formatted).toBe('₹19.97 / ml');
    expect(computePricePerUnit(0, '50 g')).toBeNull();
    expect(computePricePerUnit(465, 'Free size')).toBeNull();
  });

  it('rejects relative, malformed, and invalid timestamps with "Date unavailable"', () => {
    expect(parseValidDate('10 mins ago')).toBeNull();
    expect(parseValidDate('Just now')).toBeNull();
    expect(parseValidDate('invalid-date')).toBeNull();
    expect(parseValidDate('')).toBeNull();
    expect(parseValidDate(undefined)).toBeNull();
    expect(parseValidDate(new Date('not-a-date'))).toBeNull();

    expect(formatObservationDate('10 mins ago')).toBe('Date unavailable');
    expect(formatObservationDate('not-a-date')).toBe('Date unavailable');
    expect(formatObservationDate('2026-10-30')).toContain('2026');
    expect(formatObservationDate('29 Nov 2026, 06:30 PM IST')).toContain('2026');
  });

  it('derives lowest claims only from verified live direct in-stock offers', () => {
    const base: RetailerOffer = {
      storeId: 'myntra', storeName: 'Myntra', price: 387, shippingFee: null, deliveryDays: 'Check retailer',
      inStock: true, purchaseUrl: 'https://www.myntra.com/face-sunscreen/dot--key/21404558/buy',
      sourceType: 'verified_live', evidence: 'product_page', verificationStatus: 'verified_live', matchClassification: 'verified_match', lastUpdated: new Date().toISOString(),
    };
    const offers: RetailerOffer[] = [
      base,
      { ...base, storeId: 'flipkart', storeName: 'Flipkart', price: 299, matchClassification: 'possible_match', verificationStatus: 'cached_live', sourceType: 'cached', purchaseUrl: 'https://www.flipkart.com/dot-key/p/itm123' },
      { ...base, storeId: 'amazon', storeName: 'Amazon India', price: 249, purchaseUrl: 'https://www.amazon.in/s?k=Dot+Key+Sunscreen' },
      { ...base, storeId: 'nykaa', storeName: 'Nykaa', price: 199, inStock: false, purchaseUrl: 'https://www.nykaa.com/dot-key/p/123' },
    ];
    expect(getVerifiedLowestOffer(offers)?.storeName).toBe('Myntra');
    expect(getVerifiedLowestOffer(offers.slice(1))).toBeUndefined();
  });

  it('requires fresh checked-at evidence, a direct link, and an exact variant for verified labels', () => {
    const fresh: RetailerOffer = {
      storeId: 'myntra', storeName: 'Myntra', price: 387, originalPrice: 499, shippingFee: null,
      deliveryDays: 'Check retailer', inStock: true,
      purchaseUrl: 'https://www.myntra.com/face-sunscreen/dot--key/21404558/buy',
      sourceType: 'verified_live', evidence: 'product_page', verificationStatus: 'verified_live',
      matchClassification: 'verified_match', lastUpdated: new Date().toISOString(),
    };
    expect(isVerifiedRetailerObservation(fresh)).toBe(true);
    expect(isVerifiedRetailerObservation({ ...fresh, lastUpdated: '2020-01-01T00:00:00Z' })).toBe(false);
    expect(isVerifiedRetailerObservation({ ...fresh, purchaseUrl: 'https://www.myntra.com/search?q=sunscreen' })).toBe(false);
    expect(isVerifiedRetailerObservation({ ...fresh, matchClassification: 'possible_match' })).toBe(false);
    expect(isVerifiedRetailerObservation({ ...fresh, price: undefined } as unknown as RetailerOffer)).toBe(false);
  });

  it('enforces explicit unknown availability and sanitizes URLs safely', () => {
    expect(normalizeAvailability(undefined, undefined)).toEqual({
      status: 'unknown',
      label: 'Availability unknown',
    });
    expect(normalizeAvailability(false)).toEqual({
      status: 'out_of_stock',
      label: 'Out of Stock',
    });
    expect(sanitizeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeExternalUrl('https://www.nykaa.com/product')).toBe(
      'https://www.nykaa.com/product'
    );
  });
});

