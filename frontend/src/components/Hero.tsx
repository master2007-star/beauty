import { lazy, Suspense, useState, type RefObject } from 'react';
import { ArrowDown, ArrowRight, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { BottlePose } from '../hooks/useDiscoveryMotion';
import { Button } from './ui/button';
import { AnimatedShinyText } from './ui/animated-shiny-text';

const VeluneBottleScene = lazy(() =>
  import('./VeluneBottleScene').then((module) => ({ default: module.VeluneBottleScene }))
);

interface HeroProps {
  poseRef: RefObject<BottlePose>;
  onSceneReady: (ready: boolean) => void;
}

export function Hero({ poseRef, onSceneReady }: HeroProps) {
  return (
    <section className="pw-hero" aria-labelledby="hero-title">
      <div className="velune-stage" aria-hidden="true">
        <div className="hero-bokeh" />
        <Suspense fallback={null}>
          <VeluneBottleScene poseRef={poseRef} onReady={onSceneReady} />
        </Suspense>
      </div>
      <h1 id="hero-title">Beauty, priced<br />drop by drop.</h1>
      <div className="hero-controls">
        <span className="hero-scroll" aria-hidden="true">
          <AnimatedShinyText shimmerWidth={70}>Scroll to follow the drop</AnimatedShinyText>
          <i />
        </span>
        <Button asChild variant="outline" size="sm" className="ml-auto">
          <Link to="/#shelf-search">Discover the shelf <ArrowDown data-icon="inline-end" aria-hidden="true" /></Link>
        </Button>
      </div>
    </section>
  );
}

export function ShelfSearch({ onSearch }: { onSearch: (query: string) => void }) {
  const [query, setQuery] = useState('');
  return (
    <section className="shelf-search" id="shelf-search" aria-labelledby="shelf-search-title" tabIndex={-1}>
      <div>
        <h2 id="shelf-search-title">Find your beauty essentials.</h2>
        <p>Search by product or brand and compare prices for your exact shade or size.</p>
      </div>
      <div>
        <form className="pw-search" role="search" onSubmit={event => { event.preventDefault(); onSearch(query.trim()); }}>
          <Search size={20} aria-hidden="true" />
          <label className="sr-only" htmlFor="hero-search">Search products, brands or ingredients</label>
          <input id="hero-search" name="q" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search products or brands" />
          <Button type="submit" size="icon" className="shrink-0" aria-label="Search products">
            <ArrowRight aria-hidden="true" />
          </Button>
        </form>
        <div className="pw-chips" aria-label="Quick searches">
          <span>Try</span>
          {['sunscreen', 'serum', 'moisturiser'].map(term => (
            <button key={term} type="button" onClick={() => onSearch(term)}>{term}</button>
          ))}
        </div>
      </div>
    </section>
  );
}
