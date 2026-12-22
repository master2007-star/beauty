import { describe, expect, it } from 'vitest';
import { classifySourceType, isDirectProductUrl } from '../validation';
import { isComparableVariant, retailerSourceLabel, sortOffersCheapestFirst } from '../productComparison';
import type { RetailerOffer } from '../../types';

const offer = (overrides: Partial<RetailerOffer> = {}): RetailerOffer => ({
  storeId: 'nykaa',
  storeName: 'Nykaa',
  price: 499,
  shippingFee: null,
  deliveryDays: 'Check retailer',
  inStock: true,
  purchaseUrl: 'https://www.nykaa.com/product/p/12345',
  matchClassification: 'verified_match',
  ...overrides,
});

describe('product comparison audit', () => {
  it('sorts retailer prices cheapest-first', () => {
    expect(sortOffersCheapestFirst([{ price: 799 }, { price: 499 }, { price: 599 }]).map(row => row.price))
      .toEqual([499, 599, 799]);
  });

  it('allows a best-deal comparison only for matching exact variants', () => {
    expect(isComparableVariant(offer({ variant: '50 ml' }), '50ml')).toBe(true);
    expect(isComparableVariant(offer({ variant: 'Sebamed Clear Face Cleansing Foam 150 Ml' }), '150 ml')).toBe(true);
    expect(isComparableVariant(offer({ variant: '30 ml' }), '50 ml')).toBe(false);
    expect(isComparableVariant(offer({ matchClassification: 'possible_match' }), '50 ml')).toBe(false);
  });

  it('recognizes only direct product URLs and labels demo baselines honestly', () => {
    expect(isDirectProductUrl('https://www.nykaa.com/product/p/12345')).toBe(true);
    expect(isDirectProductUrl('https://www.nykaa.com/search/result/?q=serum')).toBe(false);
    expect(classifySourceType('demo').label).toBe('Sample catalogue baseline');
    expect(classifySourceType('discovery').label).toContain('not verified');
    expect(retailerSourceLabel(offer({ sourceType: 'demo' }))).toBe('Sample catalogue baseline');
    expect(retailerSourceLabel(offer({ sourceType: 'verified_live' }))).toBe('Retailer listing · not verified');
  });

  it('never calls demo or stale observations verified/live', () => {
    expect(retailerSourceLabel(offer({
      sourceType: 'demo',
      verificationStatus: 'sample_demo',
      matchClassification: 'verified_match',
    }))).toBe('Sample catalogue baseline');
    expect(retailerSourceLabel(offer({
      sourceType: 'verified_live',
      verificationStatus: 'verified_live',
      matchClassification: 'verified_match',
      evidence: 'retailer_api',
      lastUpdated: '2020-01-01T00:00:00Z',
    }))).toBe('Retailer listing · not verified');
  });

  it('treats empty requested variants as comparable only for verified matches', () => {
    expect(isComparableVariant(offer({ variant: '50 ml' }), '')).toBe(false);
    expect(isComparableVariant(offer({ variant: '' }), '50 ml')).toBe(true);
    expect(isComparableVariant(offer({ matchClassification: 'incompatible_mismatch' }), '')).toBe(false);
  });
});
