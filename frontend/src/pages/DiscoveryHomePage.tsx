import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, FlaskConical, Layers, Scale, Tag } from 'lucide-react';
import { useCatalogue } from '../hooks/useCatalogue';
import { getVerifiedLowestOffer } from '../lib/validation';
import { searchProductsLocal } from '../lib/matching';
import { Hero, ShelfSearch } from '../components/Hero';
import { CategoryGrid } from '../components/CategoryGrid';
import { BeautyStory } from '../components/BeautyStory';
import { RecentlyViewed } from '../components/RecentlyViewed';
import { ProductRail } from '../components/ProductRail';
import { Marquee } from '../components/Marquee';
import { CatalogueStats } from '../components/CatalogueStats';
import MagneticButton from '../components/smoothui/magnetic-button';
import { useDiscoveryMotion, type BottlePose } from '../hooks/useDiscoveryMotion';

interface DiscoveryHomePageProps {
  toggleWishlist: (id: string) => void;
  isWishlisted: (id: string) => boolean;
  onOpenUniversalSearch: (query: string) => void;
}

const routineTools = [
  { label: 'Ingredient checker', to: '/ingredients', Icon: FlaskConical },
  { label: 'Build a routine', to: '/routines', Icon: Layers },
  { label: 'Offers & coupons', to: '/offers', Icon: Tag },
  { label: 'Compare products', to: '/compare', Icon: Scale },
];

export function DiscoveryHomePage({ toggleWishlist, isWishlisted, onOpenUniversalSearch }: DiscoveryHomePageProps) {
  const { products } = useCatalogue();
  const featured = useMemo(() => [...products].sort((a, b) =>
    Number(Boolean(getVerifiedLowestOffer(b.storeOffers))) - Number(Boolean(getVerifiedLowestOffer(a.storeOffers)))
  ).slice(0, 8), [products]);
  const sunscreen = useMemo(() => searchProductsLocal(products, 'sunscreen').filter((product) =>
    product.subcategory.toLocaleLowerCase() === 'sunscreen' || product.name.toLocaleLowerCase().includes('sunscreen'),
  ), [products]);
  const home = useRef<HTMLDivElement>(null);
  const pose = useRef<BottlePose>({ lift: 0, macro: 0, gather: 0, fall: 0, ripple: 0 });
  const [sceneReady, setSceneReady] = useState(false);
  useDiscoveryMotion(home, pose, sceneReady, featured.length, sunscreen.length);
  const saved = { toggleWishlist, isWishlisted };
  return <div className="discovery-home" ref={home}>
    <Hero poseRef={pose} onSceneReady={setSceneReady} />
    <div className="shelf-light">
      <ShelfSearch onSearch={onOpenUniversalSearch} />
      <ProductRail id="catalog" title="The shelf edit" label="Featured comparisons" products={featured} {...saved} />
    <CatalogueStats />
    </div>
    <Marquee scrollDriven />
    <div className="category-light">
      <CategoryGrid />
      <ProductRail id="sunscreen" title="Sunscreen, compared" label="Daily essentials" products={sunscreen} {...saved} />
    </div>
    <section className="pw-section home-tools" aria-labelledby="beauty-tools-title">
      <h2 id="beauty-tools-title">Tools for your routine</h2>
      <div>
        {routineTools.map(({ label, to, Icon }) => (
          <MagneticButton key={to} asChild variant="ghost" radius={24} strength={0.2}>
            <Link to={to}>
              <span className="tool-icon"><Icon size={19} aria-hidden="true" /></span>
              <span>{label}</span>
              <ArrowUpRight size={17} aria-hidden="true" />
            </Link>
          </MagneticButton>
        ))}
      </div>
    </section>
    <BeautyStory />
    <section className="brand-directory pw-section" id="brands"><h2>The brand index</h2><div>
      {Array.from(new Set(products.map(p => p.brand))).sort().map(brand => <Link key={brand} to={`/search?q=${encodeURIComponent(brand)}`}>{brand}<ArrowUpRight size={15} /></Link>)}
    </div></section>
    <RecentlyViewed />
  </div>;
}
