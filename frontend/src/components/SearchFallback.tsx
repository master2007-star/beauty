import { Link } from 'react-router-dom';
import { getAllRegisteredRetailers, detectQueryIntent } from '../lib/retailers';
import type { Product } from '../types';

export function RetailerSearchLinks({ query }: { query: string }) {
  return <nav aria-label="Retailer searches" className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
    {getAllRegisteredRetailers().filter(r => r.searchUrlTemplate).map(r =>
      <a key={r.id} className="underline" href={r.searchUrlTemplate!(query)} target="_blank" rel="noopener noreferrer">Search on {r.name}</a>
    )}
  </nav>;
}

export function SearchFallback({ query, products, onOpen }: { query: string; products: Product[]; onOpen?: () => void }) {
  const category = detectQueryIntent(query).category;
  const related = products.filter(p => p.category === category);
  return <div className="pw-empty">
    <h2>No exact match found</h2>
    <Link className="underline" to={`/search?q=${encodeURIComponent(query)}`} onClick={onOpen}>Search the beauty catalogue</Link>
    <p>Other products to explore</p>
    <ul>{(related.length ? related : products).slice(0, 4).map(p =>
      <li key={p.id}><Link className="underline" to={`/product/${p.slug || p.id}`} onClick={onOpen}>{p.brand} {p.name}</Link></li>
    )}</ul>
    <RetailerSearchLinks query={query} />
  </div>;
}
