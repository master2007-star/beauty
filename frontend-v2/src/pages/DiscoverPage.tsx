import { Search, SlidersHorizontal } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ProductCard } from '@/components/ProductCard';
import { ProductQuickModal } from '@/components/ProductQuickModal';
import { useCatalogue } from '@/context/contextObjects';
import { getVerifiedDiscountPercent } from '@/services/catalogService';
import type { Product, ProductCategory } from '@/types';

type SortOption = 'popular' | 'price-asc' | 'price-desc' | 'discount' | 'rating';

export function DiscoverPage() {
  const { products } = useCatalogue();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') ?? '';
  const initialCat = (searchParams.get('category') as ProductCategory | 'all') || 'all';

  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState<ProductCategory | 'all'>(initialCat);
  const [sortBy, setSortBy] = useState<SortOption>('popular');
  const [quickProduct, setQuickProduct] = useState<Product | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = products.filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.subcategory.toLowerCase().includes(q) ||
        p.keyIngredients.some((i) => i.toLowerCase().includes(q))
      );
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'price-asc':
          return a.price - b.price;
        case 'price-desc':
          return b.price - a.price;
        case 'discount':
          return (getVerifiedDiscountPercent(b) ?? 0) - (getVerifiedDiscountPercent(a) ?? 0);
        case 'rating':
          return (b.rating ?? 0) - (a.rating ?? 0);
        default:
          return Number(Boolean(b.isTrending)) - Number(Boolean(a.isTrending));
      }
    });
  }, [products, query, category, sortBy]);

  const handleCategoryChange = (next: ProductCategory | 'all') => {
    setCategory(next);
    const params = new URLSearchParams(searchParams);
    if (next === 'all') params.delete('category');
    else params.set('category', next);
    setSearchParams(params);
  };

  return (
    <div className="bg-[#F5F0EB] py-12 sm:py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold tracking-[0.18em] text-[#49353D] uppercase">
            Product Discovery
          </p>
          <h1 className="font-editorial mt-2 text-4xl font-medium text-[#242124] sm:text-5xl">
            Compare Formulations &amp; Prices
          </h1>
          <p className="mt-3 text-sm text-[#242124]/75">
            Search by brand, product, or active ingredient across our verified beauty catalog.
          </p>
        </div>

        {/* Search & Filter Controls */}
        <div className="mt-8 flex flex-col gap-4 rounded-[24px] border border-[#49353D]/12 bg-[#FFFCFA] p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#49353D]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search e.g. Niacinamide, Cetaphil, Sunscreen..."
              className="w-full rounded-full border border-[#49353D]/15 bg-[#F5F0EB]/60 py-2.5 pl-10 pr-4 text-sm text-[#242124] focus:border-[#49353D] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['all', 'skincare', 'makeup', 'haircare', 'bodycare'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => handleCategoryChange(cat)}
                className={`rounded-full px-3.5 py-2 text-xs font-medium capitalize transition ${
                  category === cat
                    ? 'bg-[#49353D] text-[#FFFCFA]'
                    : 'bg-[#F5F0EB] text-[#242124] hover:bg-[#E5D7D3]'
                }`}
              >
                {cat === 'all' ? 'All' : cat}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-[#49353D]" />
            <select
              aria-label="Sort products"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="rounded-full border border-[#49353D]/20 bg-[#F5F0EB] px-4 py-2 text-xs font-medium text-[#242124] focus:outline-none"
            >
              <option value="popular">Popular First</option>
              <option value="price-asc">Lowest Price</option>
              <option value="price-desc">Highest Price</option>
              <option value="discount">Biggest Verified Discount</option>
              <option value="rating">Highest Rated</option>
            </select>
          </div>
        </div>

        <p className="mt-6 text-xs text-[#242124]/65 tabular-nums">
          Showing {filtered.length} {filtered.length === 1 ? 'product' : 'products'}
        </p>

        {filtered.length === 0 ? (
          <div className="mt-10 rounded-[24px] border border-[#49353D]/12 bg-[#FFFCFA] p-12 text-center">
            <p className="font-editorial text-2xl text-[#242124]">No matching products found</p>
            <p className="mt-2 text-sm text-[#242124]/65">
              Try clearing your search query or switching categories.
            </p>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {filtered.map((product, idx) => (
              <ProductCard
                key={product.id}
                product={product}
                index={idx}
                onQuickView={setQuickProduct}
              />
            ))}
          </div>
        )}
      </div>

      <ProductQuickModal product={quickProduct} onClose={() => setQuickProduct(null)} />
    </div>
  );
}
