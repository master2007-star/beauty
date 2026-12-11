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
    <BeautyStory />
    <section className="brand-directory pw-section" id="brands"><h2>the brand index.</h2><div>
      {Array.from(new Set(products.map(p => p.brand))).sort().map(brand => <Link key={brand} to={`/search?q=${encodeURIComponent(brand)}`}>{brand}<ArrowUpRight size={15} /></Link>)}
    </div></section>
    <RecentlyViewed />
  </>;
}
