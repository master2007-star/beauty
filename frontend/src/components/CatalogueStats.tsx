import { useMemo, useRef } from 'react';
import { useInView, useReducedMotion } from 'framer-motion';
import { RollingNumber } from './ui/rolling-number';
import { useCatalogue } from '../hooks/useCatalogue';
import { getVerifiedLowestOffer } from '../lib/validation';

/**
 * Catalogue proof strip. Counts are computed from the live catalogue
 * (Cult UI rolling-number counts up on view) — no fabricated figures.
 */
export function CatalogueStats() {
  const { products } = useCatalogue();
  const root = useRef<HTMLDivElement>(null);
  const inView = useInView(root, { once: true, margin: '-40px' });
  const reduced = useReducedMotion();

  const stats = useMemo(() => {
    const retailers = new Set<string>();
    let verified = 0;
    for (const product of products) {
      for (const offer of product.storeOffers) retailers.add(offer.storeId);
      if (getVerifiedLowestOffer(product.storeOffers)) verified += 1;
    }
    return [
      { label: 'Products on the shelf', value: products.length },
      { label: 'Retailers compared', value: retailers.size },
      { label: 'With a verified best price', value: verified },
    ];
  }, [products]);

  if (!products.length) return null;

  return (
    <div ref={root} className="catalogue-stats" aria-label="Catalogue at a glance">
      {stats.map((stat) => (
        <div key={stat.label}>
          <strong>
            {reduced ? (
              stat.value
            ) : (
              <RollingNumber value={inView ? stat.value : 0} mass={1} stiffness={70} damping={18} />
            )}
          </strong>
          <span>{stat.label}</span>
        </div>
      ))}
    </div>
  );
}
