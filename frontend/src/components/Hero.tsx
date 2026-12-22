import { lazy, Suspense, useState } from 'react';
import { ArrowDown, ArrowRight, Search } from 'lucide-react';

const VeluneBottleScene = lazy(() =>
  import('./VeluneBottleScene').then((module) => ({ default: module.VeluneBottleScene }))
);

export function Hero({ onSearch }: { onSearch: (query: string) => void }) {
  const [query, setQuery] = useState('');

  return (
    <section className="pw-hero" aria-labelledby="hero-title">
      <div className="hero-inner">
        <div className="hero-copy">
          <p className="hero-kicker">The beauty price guide</p>
          <h1 id="hero-title">Beauty, priced<br />drop by drop.</h1>
          <p className="hero-intro">Find your exact shade or size and compare prices across Nykaa, Amazon, Purplle and Myntra.</p>
          <form className="pw-search" role="search" onSubmit={event => { event.preventDefault(); onSearch(query.trim()); }}>
            <Search size={20} aria-hidden="true" />
            <label className="sr-only" htmlFor="hero-search">Search products, brands or ingredients</label>
            <input id="hero-search" name="q" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search products or brands" />
            <button className="search-submit" aria-label="Search products"><ArrowRight size={21} /></button>
          </form>
          <div className="pw-chips" aria-label="Quick searches">
            <span>Try</span>
            {['sunscreen', 'serum', 'moisturiser'].map(term => (
              <button key={term} type="button" onClick={() => onSearch(term)}>{term}</button>
            ))}
          </div>
        </div>

        <div className="velune-stage">
          <div className="velune-art" aria-hidden="true">
            <img className="velune-poster" src={`${import.meta.env.BASE_URL}images/velune-bottle.webp`} alt="" width="480" height="600" fetchPriority="high" />
            <Suspense fallback={null}>
              <VeluneBottleScene />
            </Suspense>
          </div>
          <a className="stage-caption" href="#catalog">Discover the shelf <ArrowDown size={15} aria-hidden="true" /></a>
        </div>
      </div>
    </section>
  );
}
