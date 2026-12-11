import { useRef } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { ProductCard } from './ProductCard';
import type { Product } from '../types';

interface RailProps {
  title: string;
  label: string;
  id: string;
  products: Product[];
  isWishlisted: (id: string) => boolean;
  toggleWishlist: (id: string) => void;
}

export function ProductRail({ title, label, id, products, isWishlisted, toggleWishlist }: RailProps) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; left: number } | null>(null);
  const dragged = useRef(false);
  const reduced = useReducedMotion();
  function scroll(direction: number) {
    const el = track.current;
    const card = el?.firstElementChild;
    if (el && card) el.scrollBy({ left: direction * (card.getBoundingClientRect().width + parseFloat(getComputedStyle(el).columnGap)), behavior: reduced ? 'instant' : 'smooth' });
  }
  if (!products.length) return null;
  return (
    <section className="pw-section" id={id} aria-labelledby={id + '-title'}>
      <div className="pw-section-heading"><div><p className="pw-eyebrow">{label}</p><h2 id={id + '-title'}>{title}</h2></div>
        <div className="rail-arrows">
          <button onClick={() => scroll(-1)} aria-label={'Scroll ' + title + ' left'}><ArrowLeft size={19} /></button>
          <button onClick={() => scroll(1)} aria-label={'Scroll ' + title + ' right'}><ArrowRight size={19} /></button>
        </div>
      </div>
      <div className="product-track" ref={track}
        onDragStart={e => e.preventDefault()}
        onPointerDown={e => {
          dragged.current = false;
          if (e.pointerType === 'mouse' && e.button === 0) drag.current = { x: e.clientX, left: e.currentTarget.scrollLeft };
        }}
        onPointerMove={e => {
          if (!drag.current || !e.buttons) return;
          const delta = e.clientX - drag.current.x;
          if (Math.abs(delta) < 6 && !dragged.current) return;
          dragged.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.classList.add('dragging');
          e.currentTarget.scrollLeft = drag.current.left - delta;
        }}
        onPointerUp={e => { drag.current = null; e.currentTarget.classList.remove('dragging'); }}
        onPointerCancel={e => { drag.current = null; e.currentTarget.classList.remove('dragging'); }}
        onClickCapture={e => { if (dragged.current && e.detail) { e.preventDefault(); e.stopPropagation(); dragged.current = false; } }}>
        {products.map((product, i) =>
          <motion.div key={product.id} initial={reduced ? false : { y: 12, opacity: 0 }} whileInView={{ y: 0, opacity: 1 }}
            viewport={{ once: true }} transition={{ duration: .35, delay: (i % 4) * .045 }}>
            <ProductCard product={product} saved={isWishlisted(product.id)} onSave={toggleWishlist} />
          </motion.div>)}
      </div>
    </section>
  );
}
