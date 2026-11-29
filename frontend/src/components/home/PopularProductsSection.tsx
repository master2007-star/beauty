import { ArrowRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ProductCard } from '@/components/ProductCard';
import { useCatalogue } from '@/context/contextObjects';
import type { Product, ProductCategory } from '@/types';

interface PopularProductsSectionProps {
  onQuickView: (product: Product) => void;
}

const TABS: { label: string; value: 'all' | ProductCategory }[] = [
  { label: 'All Popular', value: 'all' },
  { label: 'Skincare', value: 'skincare' },
  { label: 'Makeup', value: 'makeup' },
  { label: 'Haircare', value: 'haircare' },
];

export function PopularProductsSection({ onQuickView }: PopularProductsSectionProps) {
  const { products } = useCatalogue();
  const [activeTab, setActiveTab] = useState<'all' | ProductCategory>('all');

  const popularProducts = useMemo(() => {
    const filtered =
      activeTab === 'all' ? products : products.filter((p) => p.category === activeTab);
    const prioritized = [
      ...filtered.filter((p) => p.isTrending),
      ...filtered.filter((p) => !p.isTrending),
    ];
    return prioritized.slice(0, 8);
  }, [products, activeTab]);

  return (
    <section className="bg-[#F5F0EB] py-16 sm:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-end">
          <div>
            <p className="text-xs font-semibold tracking-[0.18em] text-[#49353D] uppercase">
              Most Compared
            </p>
            <h2 className="font-editorial mt-2 text-4xl font-medium text-[#242124] sm:text-5xl">
              Popular Formulations
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => setActiveTab(tab.value)}
                className={`rounded-full px-4 py-2 text-xs font-medium transition-colors ${
                  activeTab === tab.value
                    ? 'bg-[#49353D] text-[#FFFCFA]'
                    : 'border border-[#49353D]/20 bg-[#FFFCFA] text-[#242124] hover:border-[#49353D]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {popularProducts.map((product, index) => (
            <ProductCard
              key={product.id}
              product={product}
              index={index}
              onQuickView={onQuickView}
            />
          ))}
        </div>

        <div className="mt-10 text-center">
          <Link
            to="/discover"
            className="inline-flex items-center gap-2 rounded-full border border-[#49353D]/30 bg-[#FFFCFA] px-7 py-3 text-xs font-semibold tracking-wide text-[#242124] transition-colors hover:bg-[#49353D] hover:text-[#FFFCFA]"
          >
            View All {products.length} Products
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </section>
  );
}
