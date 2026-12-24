import imageSources from '../../public/images/products/sources.json';
import type { Product } from '../types';
import { getVerifiedLowestOffer, sanitizePrice } from './validation';

const verifiedImageIds = new Set([
  'prod-03', 'prod-10', 'prod-11', 'prod-22',
  'prod-32', 'prod-33', 'prod-34', 'prod-35', 'prod-36', 'prod-37',
  'prod-38', 'prod-39', 'prod-40', 'prod-41', 'prod-42', 'prod-43',
]);
const imageRecords = imageSources.images as Record<string, { src: string; kind: string; title: string }>;

/** Public eligibility is intentionally stricter than internal candidate retention. */
export function hasVerifiedPublicImage(product: Product): boolean {
  const image = imageRecords[product.id];
  return verifiedImageIds.has(product.id)
    && Boolean(image && image.kind && image.src === product.image && image.title)
    && Boolean(product.image && !/placeholder|fallback|unsplash/i.test(product.image));
}

export function isPublicCatalogueProduct(product: Product): boolean {
  const offer = getVerifiedLowestOffer(product.storeOffers);
  return Boolean(
    offer
    && sanitizePrice(offer.originalPrice)
    && offer.originalPrice! > offer.price
    && offer.inStock === true
    && offer.variant
    && hasVerifiedPublicImage(product)
  );
}

export function publicCatalogue(products: Product[]): Product[] {
  return products.filter(isPublicCatalogueProduct);
}
