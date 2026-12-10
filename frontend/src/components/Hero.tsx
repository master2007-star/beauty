import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowDown, ArrowUpRight, Search, ShieldCheck } from 'lucide-react';
import type { Product } from '../types';
import { PerfumeStage } from './PerfumeStage';
interface HeroProps {
  spotlight: Product; onSearch: (query: string) => void; onExploreClick: () => void; onDupesClick: () => void;
  onOpenUniversalSearch?: (query?: string) => void; onSelectProduct?: (product: Product) => void;
}
export function Hero({ onSearch, onExploreClick, onOpenUniversalSearch }: HeroProps) {
  const [query, setQuery] = useState('');
  const search = (value: string) => {
    if (!value.trim()) return;
    if (onOpenUniversalSearch) onOpenUniversalSearch(value.trim());
    else { onSearch(value.trim()); onExploreClick(); }
  };
  return <section className="pw-hero" id="hero">
    <div className="pw-hero-copy">
      <motion.p initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="pw-eyebrow">THE ART OF SHOPPING BEAUTIFULLY</motion.p>
      <motion.h1 initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .8 }}>Compare Luxury<br />Beauty. <em>Pay Less.</em></motion.h1>
      <p className="pw-hero-description">Your beauty ritual, at its best price. Discover the brands you love and compare exact-variant offers across India’s favourite beauty destinations.</p>
      <form className="pw-search" role="search" onSubmit={e => { e.preventDefault(); search(query); }}>
        <Search size={20} aria-hidden="true" /><label className="sr-only" htmlFor="hero-search">Search beauty products</label>
        <input id="hero-search" name="q" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find your next beauty favourite…" />
        <button className="pw-button" type="submit">Search <ArrowUpRight size={16} aria-hidden="true" /></button>
      </form>
      <div className="pw-chips" aria-label="Explore beauty">{['Fragrance', 'Skincare', 'Makeup', 'Best Deals'].map((label, i) => <button className={i === 0 ? 'selected' : ''} key={label} onClick={() => label === 'Best Deals' ? onExploreClick() : search(label)}>{label}</button>)}</div>
      <p className="pw-trust"><ShieldCheck size={16} aria-hidden="true" /> Exact variants. Transparent prices. Beautiful choices.</p>
    </div>
    <div className="pw-hero-art"><span className="pw-art-edition">THE BEAUTY EDIT / Nº 01</span><PerfumeStage /><span className="pw-art-caption">A little luxury.<br /><i>A wiser price.</i></span></div>
    <button className="pw-scroll-cue" onClick={onExploreClick}><ArrowDown size={16} aria-hidden="true" /> DISCOVER YOUR NEXT FAVOURITE</button>
  </section>;
}
