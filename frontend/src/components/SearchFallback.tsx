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
    <p>We don’t have a confirmed catalogue record for this search yet. Retailer results are not treated as verified product matches.</p>
    <Link className="underline" to={`/search?q=${encodeURIComponent(query)}`} onClick={onOpen}>Search the beauty catalogue</Link>
    <p><a className="underline" href={`mailto:catalogue@pricewise.in?subject=${encodeURIComponent(`Catalogue request: ${query}`)}&body=${encodeURIComponent(`Please consider adding this beauty product to the catalogue: ${query}`)}`}>Request this product for the catalogue</a> <span>(request only; it won’t be added automatically)</span></p>
    {products.length > 0 && <><p>Other products to explore</p>
    <ul>{(related.length ? related : products).slice(0, 4).map(p =>
      <li key={p.id}><Link className="underline" to={`/product/${p.slug || p.id}`} onClick={onOpen}>{p.brand} {p.name}</Link></li>
    )}</ul></>}
    <RetailerSearchLinks query={query} />
  </div>;
}
