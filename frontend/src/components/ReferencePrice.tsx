import type { Product } from '../types';
import { formatINR, historicalLabel, possiblePrice } from '../lib/validation';

export function ReferencePrice({ product }: { product: Product }) {
  const offer = possiblePrice(product.storeOffers, product.quantity);
  if (!offer) return <span>Price unavailable</span>;
  return <>
    <span>{historicalLabel(offer)}</span>
    <p><strong className="price-numeric">{formatINR(offer.price)}</strong> · {offer.storeName}</p>
  </>;
}
