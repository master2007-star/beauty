import { motion } from 'motion/react';
import { ArrowRight, TrendingDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ProductCard } from '@/components/ProductCard';
import { useCatalogue } from '@/context/contextObjects';
import { formatINR, getVerifiedDiscountPercent } from '@/services/catalogService';
import type { Product } from '@/types';

interface BestDealsSectionProps {
  onQuickView: (product: Product) => void;
}

export function BestDealsSection({ onQuickView }: BestDealsSectionProps) {
  const { products } = useCatalogue();

  const dealProducts = [...products]
    .filter((p) => getVerifiedDiscountPercent(p) !== null || p.isBestDeal)
    .sort((a, b) => (getVerifiedDiscountPercent(b) ?? 0) - (getVerifiedDiscountPercent(a) ?? 0))
    .slice(0, 4);

  const totalSampleSavings = dealProducts.reduce((acc, p) => {
    if (p.originalPrice && p.originalPrice > p.price) {
      return acc + (p.originalPrice - p.price);
    }
    return acc;
  }, 0);

  return (
    <section className="bg-[#FFFCFA] py-16 sm:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-end">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-[0.18em] text-[#49353D] uppercase">
              <TrendingDown className="h-4 w-4" />
              Verified Price Drops
            </div>
            <h2 className="font-editorial mt-2 text-4xl font-medium text-[#242124] sm:text-5xl">
              Best Deals Today
            </h2>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="flex items-center gap-4 rounded-full border border-[#49353D]/15 bg-[#F5F0EB] px-5 py-2.5 text-xs"
          >
            <span className="text-[#242124]/70">Combined savings across top 4 drops:</span>
            <span className="font-semibold text-[#49353D] tabular-nums">
              {formatINR(totalSampleSavings)}
            </span>
          </motion.div>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {dealProducts.map((product, idx) => (
            <ProductCard
              key={product.id}
              product={product}
              index={idx}
              onQuickView={onQuickView}
            />
          ))}
        </div>

        <div className="mt-10 text-center">
          <Link
            to="/deals"
            className="inline-flex items-center gap-2 rounded-full bg-[#49353D] px-7 py-3 text-xs font-semibold tracking-wide text-[#FFFCFA] transition-opacity hover:opacity-95"
          >
            See All Verified Deals
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </section>
  );
}
