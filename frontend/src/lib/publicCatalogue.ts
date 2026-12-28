import { identifyRetailerFromUrl } from '../../../worker/src/retailers';
import { snapshotIdentities } from '../../../worker/src/snapshotIdentities';
import { isValidProductImageUrl } from '../../../worker/src/feedQuality';
import imageSources from '../../public/images/products/sources.json';
import type { Product } from '../types';
import { acceptedPriceRows, getPublicVerifiedOffer, isDirectProductUrl, sanitizePrice } from './validation';

const verifiedImageIds = new Set(Object.keys(snapshotIdentities));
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
    hasVerifiedPublicImage(product)
    && offer
    && sanitizePrice(offer.originalPrice) !== null
    && offer.originalPrice! >= offer.price
    && offer.inStock === true
    && Boolean(offer.variant)
    && isDirectProductUrl(offer.purchaseUrl)
  );
}

export function publicCatalogue(products: Product[]): Product[] {
  // Least-preference rule: products with an image and >=3 retailer prices
  // rank first; verified products with fewer retailer rows stay public only
  // after every qualifying product, never above them.
  return products.filter(isPublicCatalogueProduct)
    .sort((a, b) => Number(isSearchResultProduct(b)) - Number(isSearchResultProduct(a)));
}

// Recheck after conversion, which can reject incompatible Worker offers.
export function isSearchResultProduct(product: Product): boolean {
  if (!product.name || !product.brand || !hasVerifiedPublicImage(product)) return false;
  const rows = acceptedPriceRows(product.storeOffers);
  const merchants = rows.map(row => identifyRetailerFromUrl(row.purchaseUrl!)?.domain);
  return new Set(merchants.filter(Boolean)).size >= 3;
}
