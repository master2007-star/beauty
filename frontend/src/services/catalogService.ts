import { ALTERNATIVES_DATA } from '@/data/alternatives';
import { CATEGORIES_DATA, type CategoryInfo } from '@/data/categories';
import { PRODUCTS_DATA } from '@/data/products';
import { REVIEWS_DATA } from '@/data/reviews';
import { STORES_DATA } from '@/data/stores';
import type { DupeComparison, Product, RetailerOffer, ReviewItem } from '@/types';
import { getAutoLiveComparison, getProductBySlug, getProducts } from '@/utils/api';
import { generateProductSlug } from '@/utils/slug';

export function formatINR(amount: number | undefined | null): string {
  if (amount === undefined || amount === null || Number.isNaN(amount)) {
    return 'Check retailer';
  }
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function getSortedOffers(product: Product): RetailerOffer[] {
  return [...(product.storeOffers ?? [])].sort((a, b) => {
    if (a.inStock !== b.inStock) return a.inStock ? -1 : 1;
    const costA = a.totalCost ?? a.price;
    const costB = b.totalCost ?? b.price;
    return costA - costB;
  });
}

export function getLowestOffer(product: Product): RetailerOffer | undefined {
  const sorted = getSortedOffers(product);
  return sorted.find((o) => o.inStock) ?? sorted[0];
}

export function getVerifiedDiscountPercent(product: Product): number | null {
  const lowest = getLowestOffer(product);
  const effectivePrice = lowest?.price ?? product.price;
  const mrp = product.originalPrice ?? lowest?.originalPrice;
  if (!mrp || !effectivePrice || mrp <= effectivePrice) {
    return null;
  }
  return Math.round(((mrp - effectivePrice) / mrp) * 100);
}

export function getProductPath(product: Product): string {
  const slug = product.slug || generateProductSlug(product);
  return `/product/${slug}`;
}

export function getStaticProducts(): Product[] {
  return PRODUCTS_DATA;
}

export function getCategories(): CategoryInfo[] {
  return CATEGORIES_DATA;
}

export function getDupes(): DupeComparison[] {
  return ALTERNATIVES_DATA;
}

export function getEditorialReviews(): ReviewItem[] {
  return REVIEWS_DATA;
}

export function getStoreMeta(storeName: string) {
  return STORES_DATA[storeName];
}

export { getAutoLiveComparison, getProductBySlug, getProducts };
