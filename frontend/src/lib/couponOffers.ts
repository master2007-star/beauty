import type { Product, RetailerOffer } from '../types';

export interface CouponOffer {
  id: string;
  retailer: string;
  category: string;
  product: string;
  code?: string;
  terms?: string;
  discount?: number;
  price?: number;
  expiry?: string;
  url: string;
  source: string;
  checkedAt?: string;
}

export function aggregateCouponOffers(products: Product[]): CouponOffer[] {
  return products.flatMap(product => (product.storeOffers ?? [])
    .filter(offer => Boolean(offer.couponCode || offer.couponTerms || offer.couponDiscount))
    .map((offer: RetailerOffer, index) => ({
      id: `${product.id}-${offer.storeId}-${index}`,
      retailer: offer.storeName,
      category: product.subcategory || product.category,
      product: `${product.brand} ${product.name}`,
      code: offer.couponCode,
      terms: offer.couponTerms,
      discount: offer.couponDiscount,
      price: offer.price,
      expiry: product.dealExpiresAt,
      url: offer.purchaseUrl,
      source: offer.sourceType === 'verified_live' ? 'Retailer API' : `Catalogue ${offer.sourceType ?? 'unverified'} data`,
      checkedAt: offer.lastUpdated,
    })));
}

export function filterCouponOffers(offers: CouponOffer[], filters: { retailer?: string; category?: string; query?: string; now?: Date }) {
  const now = filters.now ?? new Date();
  return offers.filter(offer => {
    if (offer.expiry && !Number.isNaN(Date.parse(offer.expiry)) && Date.parse(offer.expiry) < now.getTime()) return false;
    if (filters.retailer && filters.retailer !== 'all' && offer.retailer !== filters.retailer) return false;
    if (filters.category && filters.category !== 'all' && offer.category !== filters.category) return false;
    const query = filters.query?.trim().toLowerCase();
    return !query || [offer.retailer, offer.category, offer.product, offer.code, offer.terms].some(value => value?.toLowerCase().includes(query));
  });
}

export function calculateEffectivePrice(price: number, discount: { kind: 'percent' | 'flat'; value: number }) {
  if (!Number.isFinite(price) || !Number.isFinite(discount.value) || price < 0 || discount.value < 0) return null;
  const amount = discount.kind === 'percent' ? price * Math.min(discount.value, 100) / 100 : discount.value;
  return Math.max(0, Math.round((price - amount) * 100) / 100);
}
