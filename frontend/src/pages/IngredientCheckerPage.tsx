import { useMemo, useState } from 'react';
import { AlertTriangle, Beaker, Search } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useCatalogue } from '../hooks/useCatalogue';
import { checkIngredientList, findProductsContaining, summarizeIngredients } from '../lib/ingredientChecker';

export function IngredientCheckerPage() {
  const { products } = useCatalogue();
  const [searchParams, setSearchParams] = useSearchParams();
  const [input, setInput] = useState(searchParams.get('ingredients') ?? '');
  const results = useMemo(() => checkIngredientList(input), [input]);
  const [catalogueQuery, setCatalogueQuery] = useState('');
  const matchingProducts = useMemo(() => catalogueQuery.trim() ? findProductsContaining(catalogueQuery, products) : [], [catalogueQuery, products]);

  const loadProduct = (id: string) => {
    const product = products.find((item) => item.id === id);
    if (!product) return;
    const list = product.keyIngredients.join(', ');
    setInput(list);
    setSearchParams({ ingredients: list }, { replace: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-10 sm:px-6">
      <header className="page-intro">
        <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-olive-700">
          <Beaker className="h-4 w-4 text-terracotta-500" /> ingredient guide
        </div>
        <h1 className="mt-2 font-editorial text-4xl font-bold text-olive-950 sm:text-5xl">Ingredient Checker</h1>
        <p className="mt-3 max-w-2xl text-sm text-olive-700">Make sense of an INCI list, one ingredient at a time. Explanations are general information, not medical advice.</p>
      </header>

      <section aria-labelledby="ingredient-input-heading" className="rounded-3xl border border-olive-200 bg-white p-4 shadow-luxury-card sm:p-7">
        <h2 id="ingredient-input-heading" className="sr-only">Enter ingredients</h2>
        <label htmlFor="ingredient-list" className="mb-2 block text-sm font-bold text-olive-950">Paste or type an ingredient list</label>
        <textarea id="ingredient-list" value={input} onChange={(event) => setInput(event.target.value)} rows={5}
          aria-describedby="ingredient-list-help" placeholder="Water, Glycerin, Niacinamide…" className="min-h-32 w-full resize-y rounded-2xl border border-olive-200 bg-ivory-100 p-3 text-sm text-olive-950 outline-none focus-visible:border-olive-700 focus-visible:ring-2 focus-visible:ring-olive-500 sm:p-4" />
        <p id="ingredient-list-help" className="mt-2 text-xs leading-relaxed text-olive-600">Separate names with commas, semicolons, or new lines. Duplicate names are shown once.</p>
        <div className="mt-5 rounded-2xl bg-ivory-100 p-4">
          <p className="text-xs font-bold uppercase tracking-wide text-olive-700">General guide overview</p>
          <p className="mt-1 text-sm leading-relaxed text-olive-900" role="status" aria-live="polite">{summarizeIngredients(results)}</p>
          <p className="mt-2 text-xs leading-relaxed text-olive-600">This is a local ingredient reference, not a verified assessment of a product’s safety, effectiveness, or suitability.</p>
        </div>
      </section>

      {results.length > 0 && <section aria-label="Ingredient explanations" className="space-y-3">
        {results.map((item, index) => <article key={`${index}-${item.inputName}`} className="rounded-2xl border border-olive-200 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-editorial text-xl font-bold text-olive-950">{item.inputName}</h2>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${item.known ? 'bg-olive-100 text-olive-800' : 'bg-amber-100 text-amber-900'}`}>{item.known ? 'Guide entry' : 'Not in guide'}</span>
          </div>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="font-bold text-olive-800">What it does</dt><dd className="mt-1 text-olive-700">{item.does}</dd></div>
            <div><dt className="font-bold text-olive-800">Potential benefit</dt><dd className="mt-1 text-olive-700">{item.benefit}</dd></div>
          </dl>
          {item.cautions.length > 0 && <div className="mt-4 flex gap-2 rounded-xl bg-amber-50 p-3 text-sm leading-relaxed text-amber-950"><AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" /><p><strong>General note:</strong> {item.cautions.join(' ')}</p></div>}
          <p className="mt-3 text-xs leading-relaxed text-olive-600"><strong>Reference note:</strong> {item.notes}</p>
        </article>)}
      </section>}

      <section aria-labelledby="catalogue-heading" className="rounded-3xl border border-olive-200 bg-ivory-100 p-4 sm:p-7">
        <h2 id="catalogue-heading" className="font-editorial text-2xl font-bold text-olive-950">Check a catalogue product</h2>
        <label htmlFor="catalogue-product" className="mt-4 block text-xs font-bold text-olive-700">Load its listed key ingredients</label>
        <select id="catalogue-product" defaultValue="" onChange={(event) => loadProduct(event.target.value)} className="mt-2 w-full rounded-xl border border-olive-200 bg-white px-3 py-3 text-sm text-olive-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive-700">
          <option value="">Choose a product…</option>{products.map((product) => <option key={product.id} value={product.id}>{product.brand} — {product.name}</option>)}
        </select>
        <div className="mt-6 border-t border-olive-200 pt-5">
          <label htmlFor="catalogue-ingredient" className="block text-xs font-bold text-olive-700">Find products listing an ingredient</label>
          <div className="relative mt-2"><Search aria-hidden="true" className="absolute left-3 top-3 h-4 w-4 text-olive-500" /><input id="catalogue-ingredient" value={catalogueQuery} onChange={(event) => setCatalogueQuery(event.target.value)} aria-describedby="catalogue-search-help" placeholder="e.g. Niacinamide" className="w-full rounded-xl border border-olive-200 bg-white py-2.5 pl-9 pr-3 text-sm text-olive-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive-700" /></div>
          <p id="catalogue-search-help" className="sr-only">Search catalogue products by their listed key ingredients.</p>
          {catalogueQuery.trim() && <p className="mt-2 text-xs text-olive-600">Matches are based on catalogue key ingredients only, not complete INCI lists.</p>}
          {catalogueQuery.trim() && <ul className="mt-3 space-y-2 text-sm text-olive-800">{matchingProducts.map((product) => <li key={product.id}>{product.brand} — {product.name}</li>)}{matchingProducts.length === 0 && <li>No catalogue key-ingredient matches found.</li>}</ul>}
        </div>
      </section>
      <p className="text-xs leading-relaxed text-olive-600">Ingredient effects and tolerance depend on the complete formula and the individual. “Unknown” means this local guide has no reliable entry; it does not mean an ingredient is unsafe. This checker does not diagnose or treat any condition.</p>
    </div>
  );
}
