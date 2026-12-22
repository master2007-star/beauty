import { lazy, Suspense, useEffect, useState, type RefObject } from 'react';
import { ArrowDown, ArrowRight, Search } from 'lucide-react';
import type { BottlePose } from '../hooks/useDiscoveryMotion';

const VeluneBottleScene = lazy(() =>
  import('./VeluneBottleScene').then((module) => ({ default: module.VeluneBottleScene }))
);

export function Hero({ onSearch, poseRef }: { onSearch: (query: string) => void; poseRef: RefObject<BottlePose> }) {
  const [query, setQuery] = useState('');
  const [showScene, setShowScene] = useState(false);
  useEffect(() => {
    const media = window.matchMedia?.('(min-width: 761px) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    if (!media) return;
    const update = () => setShowScene(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const poster = `${import.meta.env.BASE_URL}images/velune-bottle.webp`;

  return (
    <section className="pw-hero" aria-labelledby="hero-title">
      <div className="hero-inner">
        <div className="hero-copy">
          <p className="hero-kicker">The beauty price guide</p>
          <div className="hero-title-frame">
            <h1 id="hero-title">
              <span className="hero-line"><span>Beauty,</span>{' '}<span>priced</span></span>{' '}
              <span className="hero-line"><span>drop</span>{' '}<span>by</span>{' '}<span>drop.</span></span>
            </h1>
          </div>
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
            <div className="velune-poster">
              <svg viewBox="0 0 480 600">
                <defs>
                  <linearGradient id="velune-glass">
                    <stop stopColor="#fff9f3" />
                    <stop offset=".52" stopColor="#ebbb9b" />
                    <stop offset="1" stopColor="#fff9f3" />
                  </linearGradient>
                  <radialGradient id="velune-serum" cx=".32" cy=".27" r=".76">
                    <stop stopColor="#fff0bf" />
                    <stop offset=".52" stopColor="#bf7948" />
                    <stop offset="1" stopColor="#864629" />
                  </radialGradient>
                </defs>
                <g className="velune-poster-bottle">
                  <g className="velune-poster-pipette">
                    <path className="velune-poster-stem" d="M229 235h22l-3 54q-2 10-8 17-6-7-8-17z" fill="url(#velune-glass)" stroke="#b87f6b" strokeWidth="1.3" />
                    <image href={poster} width="480" height="600" className="velune-poster-cap" />
                  </g>
                  <image href={poster} width="480" height="600" className="velune-poster-base" />
                  <ellipse className="velune-poster-drop" cx="240" cy="216" rx="8.5" ry="12" fill="url(#velune-serum)" />
                </g>
              </svg>
            </div>
            {showScene && <Suspense fallback={null}>
              <VeluneBottleScene poseRef={poseRef} />
            </Suspense>}
          </div>
          <a className="stage-caption" href="#catalog">Discover the shelf <ArrowDown size={15} aria-hidden="true" /></a>
        </div>
      </div>
    </section>
  );
}
