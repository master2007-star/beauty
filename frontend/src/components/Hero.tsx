import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Search } from 'lucide-react';
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { getVerifiedLowestOffer, formatINR } from '../lib/validation';
import type { Product } from '../types';
import { ProductImage } from './ProductImage';

function ShelfPhoto({ product }: { product?: Product }) {
  if (!product) return <div className="shelf-photo pw-skeleton" aria-label="Loading featured product" />;
  const best = getVerifiedLowestOffer(product.storeOffers);
  return (
    <Link className="shelf-photo" to={`/product/${product.slug || product.id}`} state={{ product }}>
      <div className="shelf-photo-image">
        <ProductImage src={product.image} alt={product.name} loading="eager" />
      </div>
      <div className="shelf-caption">
        <div><span className="pw-eyebrow">{product.brand}</span><strong>{product.subcategory}</strong></div>
        {best ? <span className="pw-best">Best Price {formatINR(best.price)}</span> : <ArrowUpRight aria-hidden="true" />}
      </div>
    </Link>
  );
}

export function Hero({ products, onSearch }: { products: Product[]; onSearch: (query: string) => void }) {
  const [query, setQuery] = useState('');
  const panel = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: panel, offset: ['start start', 'end start'] });
  const y = useTransform(scrollYProgress, [0, 1], [0, 16]);
  return (
    <section className="pw-hero" ref={panel}>
      <div className="hero-inner">
        <div className="hero-copy">
          <p className="pw-eyebrow hero-kicker"><span aria-hidden="true" /> beauty price comparison · india</p>
          <h1>your shelf,<br />clear <em>prices.</em></h1>
          <p className="hero-intro">Find your beauty favourites. Compare the same size and shade across Indian stores.</p>
          <form className="pw-search" role="search" onSubmit={event => { event.preventDefault(); onSearch(query.trim()); }}>
            <Search size={21} aria-hidden="true" />
            <label className="sr-only" htmlFor="hero-search">Search products, brands or ingredients</label>
            <input id="hero-search" name="q" value={query} onChange={event => setQuery(event.target.value)} placeholder="search products, brands, ingredients…" />
            <button className="search-submit" aria-label="Search products"><ArrowRight /></button>
          </form>
          <div className="pw-chips" aria-label="Quick searches">
            {['sunscreen', 'serum', 'moisturiser'].map(term => <button key={term} onClick={() => onSearch(term)}>{term}<ArrowUpRight size={13} /></button>)}
          </div>
        </div>
        <motion.div className="shelf-display" style={{ y: reduced ? 0 : y }}>
          <ShelfPhoto product={products.find(p => p.id === 'prod-03')} />
          <ShelfPhoto product={products.find(p => p.id === 'prod-12')} />
        </motion.div>
      </div>
    </section>
  );
}
