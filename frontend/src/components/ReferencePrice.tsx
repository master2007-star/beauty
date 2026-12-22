import type { Product } from '../types';
import { catalogueBaselineOffer, formatINR, historicalLabel, historicalOffer } from '../lib/validation';

/** Keep card and detail reference prices aligned when there is no verified offer. */
export function ReferencePrice({ product }: { product: Product }) {
  const cached = historicalOffer(product.storeOffers);
  const baseline = catalogueBaselineOffer(product.storeOffers);
  const reference = cached ?? baseline;
  const amount = reference?.price ?? product.cataloguePrice ?? product.price;
  if (!(amount > 0)) return <span>Price unavailable</span>;

  return <>
    <span>{cached ? historicalLabel(cached) : baseline ? 'Catalogue baseline · demo' : 'Catalogue baseline'}</span>
    <p><strong className="price-numeric">{formatINR(amount)}</strong>{reference && ` · ${reference.storeName}`}</p>
  </>;
}
