import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Search } from 'lucide-react';
import { useReducedMotion } from 'framer-motion';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import type { Product } from '../types';
import { getVerifiedLowestOffer, formatINR } from '../lib/validation';
import { ProductImage } from './ProductImage';

function ShelfPhoto({ product }: { product?: Product }) {
  if (!product) return null;
  const best = getVerifiedLowestOffer(product.storeOffers);
  return (
    <Link className="shelf-photo" to={`/product/${product.slug || product.id}`} state={{ product }}>
      <div className="shelf-photo-image"><ProductImage src={product.image} alt={product.name} loading="eager" /></div>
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
  const bottle = useRef<HTMLDivElement>(null);
  const dropper = useRef<HTMLDivElement>(null);
  const fallingDrop = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced || typeof window.matchMedia !== 'function' || !panel.current || !bottle.current || !dropper.current || !fallingDrop.current) return;
    gsap.registerPlugin(ScrollTrigger);
    const lenis = new Lenis({ autoRaf: false, anchors: true });
    const onScroll = () => ScrollTrigger.update();
    const tick = (time: number) => lenis.raf(time * 1000);
    lenis.on('scroll', onScroll);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    const context = gsap.context(() => {
      const sequence = gsap.timeline({
        scrollTrigger: {
          trigger: panel.current,
          start: 'top top',
          end: 'bottom top',
          scrub: 0.65,
        },
      });
      sequence.to(dropper.current, { y: -74, rotate: -3, ease: 'none' }, 0.12)
        .to(fallingDrop.current, { y: 190, opacity: 1, scale: 0.76, ease: 'none' }, 0.42)
        .to(fallingDrop.current, { opacity: 0, ease: 'none' }, 0.72)
        .to(bottle.current, { y: 24, rotate: 2, ease: 'none' }, 0);
    }, panel);
    return () => {
      context.revert();
      gsap.ticker.remove(tick);
      lenis.destroy();
    };
  }, [reduced]);
  return (
    <section className="pw-hero velune-hero" ref={panel}>
      <div className="hero-inner">
        <div className="hero-copy">
          <p className="pw-eyebrow hero-kicker"><span aria-hidden="true" /> Nykaa · Amazon · Purplle · Myntra</p>
          <h1>Beauty,<br />priced drop<br />by drop.</h1>
          <p className="hero-intro">Find the exact product and size, then compare retailer prices before you buy. When a checked offer isn’t available, we’ll say so.</p>
          <form className="pw-search" role="search" onSubmit={event => { event.preventDefault(); onSearch(query.trim()); }}>
            <Search size={21} aria-hidden="true" />
            <label className="sr-only" htmlFor="hero-search">Search products, brands or ingredients</label>
            <input id="hero-search" name="q" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search products, brands, ingredients…" />
            <button className="search-submit" aria-label="Search products"><ArrowRight /></button>
          </form>
          <div className="pw-chips" aria-label="Quick searches">
            {['sunscreen', 'serum', 'moisturiser'].map(term => <button key={term} onClick={() => onSearch(term)}>{term}<ArrowUpRight size={13} /></button>)}
          </div>
        </div>
        <div className="velune-stage" aria-hidden="true">
          <div className="serum-bottle" ref={bottle}>
            <div className="serum-dropper" ref={dropper}><span className="dropper-bulb" /><span className="dropper-stem" /></div>
            <div className="serum-neck" />
            <div className="serum-cap" />
            <div className="serum-glass"><span className="serum-label">PRICEWISE<small>serum · 30 ml</small></span></div>
            <span className="glass-glint" />
          </div>
          <span className="falling-serum-drop" ref={fallingDrop} />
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
