import { isValidProductImageUrl } from '../../../worker/src/feedQuality';
import imageSources from '../../public/images/products/sources.json';
import type { Product } from '../types';
import { getPublicVerifiedOffer, isDirectProductUrl, sanitizePrice } from './validation';

const verifiedImageIds = new Set([
  'prod-03', 'prod-10', 'prod-11', 'prod-22',
  'prod-32', 'prod-33', 'prod-34', 'prod-35', 'prod-36', 'prod-37',
  'prod-38', 'prod-39', 'prod-40', 'prod-41', 'prod-42', 'prod-43',
]);
const imageRecords = imageSources.images as Record<string, { src: string; kind: string; title: string }>;

function isDynamicDiscoveryId(id: string): boolean {
  return /^(?:search-|live-|shopify-|serpapi-|web-)/.test(String(id || ''));
}

/** Public eligibility is intentionally stricter than internal candidate retention. */
export function hasVerifiedPublicImage(product: Product): boolean {
  const image = imageRecords[product.id];
  if (verifiedImageIds.has(product.id)) {
    return Boolean(image && image.kind && image.src === product.image && image.title)
      && isValidProductImageUrl(product.image);
  }
  // Dynamically discovered live products must carry a real external HTTPS product image URL
  // (never a local demo asset path, placeholder, or stock-photo URL).
  if (isDynamicDiscoveryId(product.id) && /^https:\/\//i.test(product.image || '')) {
    return isValidProductImageUrl(product.image);
  }
  return false;
}

export function isPublicCatalogueProduct(product: Product): boolean {
  // Stale-but-verified (<=30d) offers stay public with a last-checked label;
  // the 24h live gate only controls the "Verified live price" claim.
  const offer = getPublicVerifiedOffer(product.storeOffers);
  return Boolean(
    offer
    && sanitizePrice(offer.originalPrice) !== null
    && offer.originalPrice! >= offer.price
    && offer.inStock === true
    && Boolean(offer.variant)
    && isDirectProductUrl(offer.purchaseUrl)
    && hasVerifiedPublicImage(product)
  );
}

export function publicCatalogue(products: Product[]): Product[] {
  return products.filter(isPublicCatalogueProduct);
}
