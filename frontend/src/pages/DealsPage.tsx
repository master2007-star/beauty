import { TrendingDown } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ProductCard } from '@/components/ProductCard';
import { ProductQuickModal } from '@/components/ProductQuickModal';
import { useCatalogue } from '@/context/contextObjects';
import { getVerifiedDiscountPercent } from '@/services/catalogService';
import type { Product } from '@/types';

export function DealsPage() {
  const { products } = useCatalogue();
  const [quickProduct, setQuickProduct] = useState<Product | null>(null);

  const deals = useMemo(() => {
    return [...products]
      .filter((p) => getVerifiedDiscountPercent(p) !== null || p.isBestDeal)
      .sort((a, b) => (getVerifiedDiscountPercent(b) ?? 0) - (getVerifiedDiscountPercent(a) ?? 0));
  }, [products]);

  return (
    <div className="bg-[#F5F0EB] py-12 sm:py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-[0.18em] text-[#49353D] uppercase">
            <TrendingDown className="h-4 w-4" />
            Verified Price Drops
          </div>
          <h1 className="font-editorial mt-2 text-4xl font-medium text-[#242124] sm:text-5xl">
            Deals &amp; Markdowns
          </h1>
          <p className="mt-3 text-sm text-[#242124]/75">
            Every deal shown is calculated strictly from verified merchant offer prices against
            documented MRP.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {deals.map((product, idx) => (
            <ProductCard
              key={product.id}
              product={product}
              index={idx}
              onQuickView={setQuickProduct}
            />
          ))}
        </div>
      </div>

      <ProductQuickModal product={quickProduct} onClose={() => setQuickProduct(null)} />
    </div>
  );
}
