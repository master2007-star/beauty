import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import type { Product } from '../types';
import { findDupes } from '../lib/dupeFinder';
import { formatINR } from '../lib/validation';
import { ProductImage } from './ProductImage';

export const DupeFinderSection: React.FC<{ product: Product; catalogue: Product[] }> = ({ product, catalogue }) => {
  const matches = findDupes(product, catalogue);

  return (
    <section className="rounded-3xl border border-rose-200 bg-white p-5 sm:p-7 shadow-soft-lift" aria-labelledby="dupe-finder-heading">
      <div className="mb-5">
        <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-rose-600">
          <Sparkles className="h-4 w-4" /> Dupe Finder
        </div>
        <h2 id="dupe-finder-heading" className="font-editorial text-2xl font-bold text-espresso-900">Similar formulas, smaller price tags</h2>
        <p className="mt-1 text-sm text-espresso-600">Matches are based on shared listed key ingredients and category—not a claim of identical performance.</p>
      </div>
      {matches.length === 0 ? (
        <p className="rounded-2xl border border-rose-100 bg-ivory px-4 py-5 text-sm text-espresso-600">
          No cheaper catalogue alternatives with shared key ingredients found for this product yet.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {matches.map(({ product: alternative, sharedIngredients, savings }) => (
            <Link key={alternative.id} to={`/product/${alternative.slug || alternative.id}`} className="group flex gap-4 rounded-2xl border border-rose-100 bg-ivory/60 p-4 transition hover:border-rose-300 hover:bg-rose-50">
              <ProductImage compact src={alternative.image} alt={alternative.name} className="h-20 w-20 shrink-0 rounded-xl bg-white object-cover" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-espresso-500">{alternative.brand} · {alternative.category}</p>
                <h3 className="mt-0.5 line-clamp-2 font-semibold text-espresso-900">{alternative.name}</h3>
                <p className="mt-1 text-xs text-espresso-600">Shares: {sharedIngredients.join(', ')}</p>
                <p className="mt-2 text-sm font-bold text-rose-700">{formatINR(alternative.price)} <span className="font-normal text-espresso-600">· saves {formatINR(savings)} vs {formatINR(product.price)}</span></p>
                <p className="mt-1 text-[11px] text-espresso-500">Catalogue baseline price (not a live offer)</p>
              </div>
              <ArrowUpRight className="h-4 w-4 shrink-0 text-rose-500 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </Link>
          ))}
        </div>
      )}
    </section>
  );
};
