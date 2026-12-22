import { useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { useCatalogue } from '../hooks/useCatalogue';
import { getVerifiedLowestOffer } from '../lib/validation';
import { searchProductsLocal } from '../lib/matching';
import { Hero } from '../components/Hero';
import { CategoryGrid } from '../components/CategoryGrid';
import { BeautyStory } from '../components/BeautyStory';
import { RecentlyViewed } from '../components/RecentlyViewed';
import { ProductRail } from '../components/ProductRail';
import { Marquee } from '../components/Marquee';
import { useDiscoveryMotion, type BottlePose } from '../hooks/useDiscoveryMotion';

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
  const home = useRef<HTMLDivElement>(null);
  const pose = useRef<BottlePose>({ lift: 0, pullback: 0, turn: 0, zoom: 0, gather: 0, fall: 0 });
  useDiscoveryMotion(home, pose, featured.length, sunscreen.length);
  const saved = { toggleWishlist, isWishlisted };
  return <div className="discovery-home" ref={home}>
    <Hero onSearch={onOpenUniversalSearch} poseRef={pose} />
    <Marquee scrollDriven />
    <ProductRail id="catalog" title="The shelf edit" label="Featured comparisons" products={featured} {...saved} />
    <CategoryGrid />
    <ProductRail id="sunscreen" title="Sunscreen, compared" label="Daily essentials" products={sunscreen} {...saved} />
    <section className="pw-section home-tools" aria-labelledby="beauty-tools-title">
      <h2 id="beauty-tools-title" data-scroll-reveal>Tools for your routine</h2>
      <div data-scroll-reveal>
        <Link to="/ingredients">Ingredient checker <ArrowUpRight size={17} aria-hidden="true" /></Link>
        <Link to="/routines">Build a routine <ArrowUpRight size={17} aria-hidden="true" /></Link>
        <Link to="/offers">Offers & coupons <ArrowUpRight size={17} aria-hidden="true" /></Link>
        <Link to="/compare">Compare products <ArrowUpRight size={17} aria-hidden="true" /></Link>
      </div>
    </section>
    <BeautyStory />
    <section className="brand-directory pw-section" id="brands"><h2 data-scroll-reveal>The brand index</h2><div data-scroll-reveal>
      {Array.from(new Set(products.map(p => p.brand))).sort().map(brand => <Link key={brand} to={`/search?q=${encodeURIComponent(brand)}`}>{brand}<ArrowUpRight size={15} /></Link>)}
    </div></section>
    <RecentlyViewed />
  </div>;
}
