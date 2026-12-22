import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';

const categories = [
  ['skincare', 'serums'], ['makeup', 'lipstick'], ['haircare', 'haircare'], ['sunscreen', 'sunscreen'],
];

export function CategoryGrid() {
  return <section className="pw-section categories" id="categories">
    <div className="pw-section-heading" data-scroll-reveal><h2>Browse by category</h2><Link className="text-link" to="/search">View all <ArrowUpRight size={16} aria-hidden="true" /></Link></div>
    <div className="category-grid" data-scroll-reveal>{categories.map(([name, image]) =>
      <Link key={name} to={`/search?q=${name}`}><img src={`${import.meta.env.BASE_URL}images/categories/${image}.webp`} alt="" width="480" height="480" loading="lazy" />
        <span>{name}<ArrowUpRight size={21} aria-hidden="true" /></span>
      </Link>)}</div>
  </section>;
}
