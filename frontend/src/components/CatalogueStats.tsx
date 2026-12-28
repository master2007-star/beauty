import { useMemo } from 'react';
import { useCatalogue } from '../hooks/useCatalogue';
import { getVerifiedLowestOffer, isPublicVerifiedOffer } from '../lib/validation';

/**
 * Catalogue proof strip. Counts are computed from the live catalogue
 * (Cult UI rolling-number counts up on view) — no fabricated figures.
 */
export function CatalogueStats() {
  const { products } = useCatalogue();
  const stats = useMemo(() => {
    const retailers = new Set<string>();
    let verified = 0;
    for (const product of products) {
      for (const offer of product.storeOffers.filter(isPublicVerifiedOffer)) retailers.add(offer.storeName);
      if (getVerifiedLowestOffer(product.storeOffers)) verified += 1;
    }
    return [
      { label: 'Products on the shelf', value: products.length },
      { label: 'Retailers compared', value: retailers.size },
      { label: 'With a verified live price', value: verified },
      { label: 'With a last-checked price', value: products.length - verified },
    ];
  }, [products]);

  if (!products.length) return null;

  return (
    <div className="catalogue-stats" aria-label="Catalogue at a glance">
      {stats.map((stat) => (
        <div key={stat.label}>
          <strong>{stat.value}</strong>
          <span>{stat.label}</span>
        </div>
      ))}
    </div>
  );
}
