import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { useCatalogue } from '../hooks/useCatalogue';
import { getVerifiedLowestOffer } from '../lib/validation';
import { searchProductsLocal } from '../lib/matching';
import { Hero } from '../components/Hero';
import { CategoryGrid } from '../components/CategoryGrid';
import { BeautyStory } from '../components/BeautyStory';
import { RecentlyViewed } from '../components/RecentlyViewed';
import { Marquee } from '../components/Marquee';
import { ProductRail } from '../components/ProductRail';

interface DiscoveryHomePageProps {
  toggleWishlist: (id: string) => void;
  isWishlisted: (id: string) => boolean;
  onOpenUniversalSearch: (query: string) => void;
}

export function DiscoveryHomePage({ toggleWishlist, isWishlisted, onOpenUniversalSearch }: DiscoveryHomePageProps) {
  const { products } = useCatalogue();
  const featured = useMemo(() => [...products].sort((a, b) =>
    Number(Boolean(getVerifiedLowestOffer(b.storeOffers))) - Number(Boolean(getVerifiedLowestOffer(a.storeOffers)))
  ).slice(0, 8), [products]);
  const sunscreen = useMemo(() => searchProductsLocal(products, 'sunscreen'), [products]);
  const saved = { toggleWishlist, isWishlisted };
  return <>
    <Hero products={products} onSearch={onOpenUniversalSearch} />
    <Marquee />
    <ProductRail id="catalog" title="the shelf edit." label="featured comparisons" products={featured} {...saved} />
    <CategoryGrid />
    <ProductRail id="sunscreen" title="sunscreen, compared." label="daily essentials" products={sunscreen} {...saved} />
    <section className="pw-section" aria-labelledby="beauty-tools-title">
      <p className="pw-eyebrow">a little more perspective</p>
      <h2 id="beauty-tools-title" className="font-editorial text-3xl">tools for your beauty shelf.</h2>
      <div className="mt-5 flex flex-wrap gap-3">
        <Link className="rounded-full border border-rose-200 bg-white px-4 py-2 text-sm hover:bg-rose-50" to="/ingredients">ingredient checker <ArrowUpRight size={14} className="ml-1 inline" /></Link>
        <Link className="rounded-full border border-rose-200 bg-white px-4 py-2 text-sm hover:bg-rose-50" to="/routines">build a routine <ArrowUpRight size={14} className="ml-1 inline" /></Link>
        <Link className="rounded-full border border-rose-200 bg-white px-4 py-2 text-sm hover:bg-rose-50" to="/offers">offers & coupons <ArrowUpRight size={14} className="ml-1 inline" /></Link>
        <Link className="rounded-full border border-rose-200 bg-white px-4 py-2 text-sm hover:bg-rose-50" to="/compare">compare products <ArrowUpRight size={14} className="ml-1 inline" /></Link>
      </div>
    </section>
    <BeautyStory />
    <section className="brand-directory pw-section" id="brands"><h2>the brand index.</h2><div>
      {Array.from(new Set(products.map(p => p.brand))).sort().map(brand => <Link key={brand} to={`/search?q=${encodeURIComponent(brand)}`}>{brand}<ArrowUpRight size={15} /></Link>)}
    </div></section>
    <RecentlyViewed />
  </>;
}
