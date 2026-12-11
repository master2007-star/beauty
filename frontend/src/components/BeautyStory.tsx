import { useRef } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';

const steps = [
  ['find it.', 'Search by product, brand or ingredient. Pick the size or shade on your shelf.'],
  ['compare it.', 'See retailer offers side by side, with stock, price source and last-checked time.'],
  ['make it yours.', 'Open the retailer’s product page to confirm delivery and the final checkout price.'],
];

export function BeautyStory() {
  const section = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: section, offset: ['start end', 'center center'] });
  const first = useTransform(scrollYProgress, [0, .55], [.55, 1]);
  const second = useTransform(scrollYProgress, [.25, .9], [.55, 1]);
  return <>
    <section ref={section} id="about" className="story-panel">
      <p className="pw-eyebrow">the pricewise approach</p>
      <h2><motion.span style={{ opacity: reduced ? 1 : first }}>same formula.</motion.span>
        <motion.span style={{ opacity: reduced ? 1 : second }}>same shade.</motion.span>
        a <em>clearer</em> price.</h2>
      <p>Only the lowest verified, in-stock offer for an exact variant earns Best Price. You can see when each store was last checked.</p>
    </section>
    <section className="pw-section how-it-works"><div className="pw-section-heading"><h2>how it works.</h2></div>
      <ol>{steps.map(([name, copy], i) => <li key={name}><span aria-hidden="true">{String(i + 1).padStart(2, '0')}</span><h3>{name}</h3><p>{copy}</p></li>)}</ol>
    </section>
  </>;
}
