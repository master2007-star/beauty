import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Search } from 'lucide-react';
import type { Product } from '../types';
import { getVerifiedLowestOffer, catalogueBaselineOffer, formatINR } from '../lib/validation';
import { ProductImage } from './ProductImage';

const VeluneBottleScene = lazy(() =>
  import('./VeluneBottleScene').then((module) => ({ default: module.VeluneBottleScene }))
);

function ShelfPhoto({ product }: { product?: Product }) {
  if (!product) return null;
  const best = getVerifiedLowestOffer(product.storeOffers);
  const baseline = catalogueBaselineOffer(product.storeOffers);
  return (
    <Link className="shelf-photo" to={`/product/${product.slug || product.id}`} state={{ product }}>
      <div className="shelf-photo-image"><ProductImage src={product.image} alt={product.name} loading="eager" /></div>
      <div className="shelf-caption">
        <div><span className="pw-eyebrow">{product.brand}</span><strong>{product.subcategory}</strong></div>
        {best ? <span className="pw-best">Best Price {formatINR(best.price)}</span> : baseline ? <span className="shelf-baseline">{formatINR(baseline.price)} · demo</span> : <ArrowUpRight aria-hidden="true" />}
      </div>
    </Link>
  );
}

export function Hero({ products, onSearch }: { products: Product[]; onSearch: (query: string) => void }) {
  const [query, setQuery] = useState('');
  const [isBottleSceneEnabled, setIsBottleSceneEnabled] = useState(false);
  return (
    <section className="pw-hero velune-hero">
      <div className="hero-inner">
        <div className="hero-copy">
          <p className="pw-eyebrow hero-kicker"><span aria-hidden="true" /> Nykaa · Amazon · Purplle · Myntra</p>
          <h1>Beauty,<br />priced drop<br />by drop.</h1>
          <p className="hero-intro">Find the exact product and size, then compare retailer prices before you buy. When a checked offer isn’t available, we’ll say so.</p>
          <form className="pw-search" role="search" onSubmit={event => { event.preventDefault(); onSearch(query.trim()); }}>
            <Search size={21} aria-hidden="true" />
            <label className="sr-only" htmlFor="hero-search">Search products, brands or ingredients</label>
            <input id="hero-search" name="q" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search products or brands…" />
            <button className="search-submit" aria-label="Search products"><ArrowRight /></button>
          </form>
          <div className="pw-chips" aria-label="Quick searches">
            {['sunscreen', 'serum', 'moisturiser'].map(term => <button key={term} onClick={() => onSearch(term)}>{term}<ArrowUpRight size={13} /></button>)}
          </div>
        </div>
        <div className="velune-stage">
          {isBottleSceneEnabled ? (
            <Suspense fallback={<div className="velune-three-scene" aria-hidden="true" />}>
              <VeluneBottleScene />
            </Suspense>
          ) : (
            <button
              type="button"
              onClick={() => setIsBottleSceneEnabled(true)}
              aria-label="Load interactive 3D bottle"
              style={{
                position: 'absolute',
                zIndex: 2,
                left: '50%',
                top: '50%',
                transform: 'translate(-50%, -50%)',
                cursor: 'pointer',
                border: '1px solid rgb(50 25 31 / .24)',
                borderRadius: '999px',
                background: 'rgb(255 248 243 / .88)',
                color: '#32191f',
                padding: '10px 16px',
                fontSize: '12px',
              }}
            >
              View 3D bottle
            </button>
          )}
          <span className="stage-caption">One bottle. Every store.</span>
          <div className="velune-products">
            <ShelfPhoto product={products.find(p => p.id === 'prod-03')} />
            <ShelfPhoto product={products.find(p => p.id === 'prod-12')} />
          </div>
        </div>
      </div>
      <div className="velune-proof"><span>Compare the same size</span><span>See selling price beside MRP</span><span>Follow the retailer link</span></div>
    </section>
  );
}
