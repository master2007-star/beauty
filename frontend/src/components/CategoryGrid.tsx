import { motion, useReducedMotion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';

const categories = [
  ['skincare', 'serums'], ['makeup', 'lipstick'], ['haircare', 'haircare'], ['sunscreen', 'sunscreen'],
];

export function CategoryGrid() {
  const reduced = useReducedMotion();
  return <section className="pw-section categories" id="categories">
    <div className="pw-section-heading"><div><p className="pw-eyebrow">browse by category</p><h2>find your ritual.</h2></div><Link className="text-link" to="/search">view all <ArrowUpRight size={16} /></Link></div>
    <div className="category-grid">{categories.map(([name, image], i) =>
      <motion.div key={name} initial={reduced ? false : { opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * .05 }}>
        <Link to={`/search?q=${name}`}><img src={`${import.meta.env.BASE_URL}images/categories/${image}.webp`} alt="" width="480" height="480" loading="lazy" />
          <span>{name}<ArrowUpRight size={21} /></span>
        </Link>
      </motion.div>)}</div>
  </section>;
}
