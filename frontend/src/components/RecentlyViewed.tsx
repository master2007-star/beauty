import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Product } from '../types';
import { ProductImage } from './ProductImage';

export function RecentlyViewed() {
  const [items] = useState<Product[]>(() => {
    try { const saved = JSON.parse(localStorage.getItem('pricewise:recently-viewed') || '[]'); return Array.isArray(saved) ? saved.slice(0,4) : []; } catch { return []; }
  });
  if (!items.length) return null;
  return <section className="pw-edit" aria-label="Recently viewed"><div className="pw-section-heading"><h2>A second <em>look.</em></h2><p>Your recently viewed beauty.</p></div><div className="pw-results-grid">{items.map(p => <Link key={p.id} className="pw-edit-card recent-card" to={`/product/${p.slug || p.id}?q=${encodeURIComponent(p.brand + ' ' + p.name)}`} state={{product:p}}><div className="pw-edit-image"><ProductImage src={p.image} alt={p.name} className="w-full h-full object-contain" loading="lazy" /></div><div className="pw-edit-copy"><p className="pw-eyebrow">{p.brand}</p><h3>{p.name}</h3><p>{p.quantity}</p><span className="pw-text-link">Check current offers →</span></div></Link>)}</div></section>;
}
