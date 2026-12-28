import { SearchFallback } from '../components/SearchFallback';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRight, Search } from 'lucide-react';
import { useCatalogue } from '../hooks/useCatalogue';
import { useWishlist } from '../hooks/useWishlist';
import { searchProductsLocal } from '../lib/matching';
import { correctBeautyTypos } from '../../../worker/src/feedQuality';
import { searchUniversalProducts, convertWorkerSearchProduct, saveDiscoveredProductsLocally } from '../lib/searchEngine';
import { getPublicVerifiedOffer, formatINR, computeVerifiedDiscount } from '../lib/validation';
import { ProductCard } from '../components/ProductCard';
import { Button } from '../components/ui/button';
import type { Product } from '../types';
import { hasVerifiedPublicImage, isPublicCatalogueProduct, isSearchResultProduct } from '../lib/publicCatalogue';

export function SearchResultsPage() {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') || '';
  const [input, setInput] = useState(query);
  const [remote, setRemote] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const { products } = useCatalogue();
  const { isWishlisted, toggleWishlist } = useWishlist();

  useEffect(() => {
    setInput(query);
    setRemote([]);
    setError(false);
    setLoading(query.length >= 2);
    if (query.length < 2) return;
    let active = true;
    const controller = new AbortController();
    void searchUniversalProducts(query, { signal: controller.signal })
      .then(results => {
        if (!active) return;
        const converted = results.map(convertWorkerSearchProduct);
        const verified = converted.filter(isPublicCatalogueProduct);
        if (verified.length) saveDiscoveredProductsLocally(verified);
        setRemote(converted.filter(p => hasVerifiedPublicImage(p) && p.storeOffers.length > 0));
      })
      .catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [query]);

  const pool = useMemo(() => {
    const unique = new Map<string, Product>();
    for (const product of [...searchProductsLocal(products.filter(isPublicCatalogueProduct), query), ...remote]) {
      const key = `${product.brand}|${product.name}|${product.quantity}`.toLowerCase();
      const local = unique.get(key);
      unique.set(key, local ? {
        ...local,
        image: local.image || product.image,
        storeOffers: [...local.storeOffers, ...product.storeOffers],
      } : product);
    }
    return [...unique.values()];
  }, [products, remote, query]);

  const strictCategory = useMemo(() => {
    const term = correctBeautyTypos(query.trim()).toLocaleLowerCase();
    const categories: Record<string, string> = {
      sunscreen: 'sunscreen',
      toner: 'toners',
      serum: 'serums',
      'face wash': 'face wash',
      cleanser: 'cleanser',
      moisturiser: 'moisturiser',
      moisturizer: 'moisturiser',
      shampoo: 'shampoo',
      conditioner: 'conditioner',
      perfume: 'perfume',
      fragrance: 'perfume',
      lipstick: 'lipstick',
      foundation: 'foundation',
      mascara: 'mascara',
    };
    return Object.entries(categories).find(([keyword]) => term === keyword || term.startsWith(`${keyword} `))?.[1];
  }, [query]);
  const relevantPool = strictCategory
    ? pool.filter((product) => product.subcategory.toLocaleLowerCase() === strictCategory
      || correctBeautyTypos(product.name).toLocaleLowerCase().includes(strictCategory.replace(/^(serum|toner)s$/, '$1')))
    : pool;

  const brand = params.get('brand'), category = params.get('category'), retailer = params.get('retailer');
  const budget = Number(params.get('price') || 0), sort = params.get('sort');
  const filteredPool = relevantPool.filter(p => {
    const best = getPublicVerifiedOffer(p.storeOffers);
    return (!brand || p.brand === brand)
      && (!category || p.subcategory === category || p.category === category)
      && (!retailer || p.storeOffers.some(o => o.storeName === retailer)) && (!budget || Boolean(best && best.price <= budget));
  }).sort((a, b) => {
    const first = getPublicVerifiedOffer(a.storeOffers), second = getPublicVerifiedOffer(b.storeOffers);
    if (sort === 'price-asc') return (first?.price ?? Infinity) - (second?.price ?? Infinity);
    if (sort === 'price-desc') return (second?.price ?? -Infinity) - (first?.price ?? -Infinity);
    if (sort === 'rating') return (b.rating ?? -1) - (a.rating ?? -1);
    if (sort === 'discount') return (computeVerifiedDiscount(second?.price, second?.originalPrice)?.percent ?? -1)
      - (computeVerifiedDiscount(first?.price, first?.originalPrice)?.percent ?? -1);
    return 0;
  });
  // Least-preference rule: >=3 retailer prices + image first/main;
  // fewer retailer rows only in the bottom section, never above qualifying.
  const rows = filteredPool.filter(isSearchResultProduct);
  const leastRows = filteredPool.filter(p => !isSearchResultProduct(p));

  function filter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  }
  function remember(p: Product) {
    try { localStorage.setItem(`pricewise:search-product:${p.slug || p.id}`, JSON.stringify(p)); } catch { /* Route state still carries the product. */ }
  }
  const popularSearches = ['sunscreen', 'serum', 'moisturiser', 'face wash'];
  const facets = [
    { key: 'brand', options: pool.map(p => p.brand) },
    { key: 'category', options: pool.map(p => p.subcategory) },
    { key: 'retailer', options: pool.flatMap(p => p.storeOffers.map(o => o.storeName)) },
  ];
  return <section className="pw-results">
    <div className="search-header">
      <p className="pw-eyebrow">beauty directory</p><h1>{query || 'find your favourite.'}</h1>
      <form className="pw-search" role="search" onSubmit={e => { e.preventDefault(); setParams(input.trim() ? { q: input.trim() } : {}); }}>
        <Search size={20} /><label htmlFor="results-query" className="sr-only">Search all beauty</label>
        <input id="results-query" value={input} onChange={e => setInput(e.target.value)} placeholder="search products, brands, ingredients…" />
        <button className="search-submit" aria-label="Run search"><ArrowRight /></button>
      </form>
      <nav aria-label="Popular searches" className="pw-popular-searches">
        {popularSearches.map(term => (
          <Button key={term} type="button" variant="outline" size="sm" onClick={() => setParams({ q: term })}>{term}</Button>
        ))}
      </nav>
    </div>
    <div className="pw-filters">{facets.map(({ key, options }) => <label key={key}><span className="sr-only">{key}</span>
      <select value={params.get(key) || ''} onChange={e => filter(key, e.target.value)}>
        <option value="">{key}</option>{[...new Set(options)].sort().map(option => <option key={option}>{option}</option>)}
      </select></label>)}
      <label><span className="sr-only">Price</span><select value={budget || ''} onChange={e => filter('price', e.target.value)}>
        <option value="">any price</option>{[500, 1000, 2500].map(limit => <option key={limit} value={limit}>up to {formatINR(limit)}</option>)}
      </select></label>
      <label><span className="sr-only">Sort</span><select value={sort || ''} onChange={e => filter('sort', e.target.value)}>
        <option value="">relevance</option><option value="price-asc">lowest price</option><option value="price-desc">highest price</option><option value="rating">highest rated</option><option value="discount">highest discount</option>
      </select></label>
    </div>
    <p className="pw-result-status" role="status">{rows.length} products · {new Set(rows.map(p => p.brand)).size} brands
      {loading && ' · checking more retailers…'}{error && ' · live search unavailable, showing catalogue results.'}</p>
    {(brand || category || retailer || budget > 0 || sort) && <button className="pw-button" type="button" onClick={() => setParams(query ? { q: query } : {})}>clear filters</button>}
    <div className="pw-results-grid">{rows.map(p =>
      <ProductCard key={p.id} product={p} saved={isWishlisted(p.id)} onSave={toggleWishlist} searchQuery={query} onOpen={remember} />
    )}{loading && !rows.length && Array.from({ length: 4 }, (_, i) => <div className="pw-skeleton" key={i} aria-hidden="true" />)}</div>
    {leastRows.length > 0 && <>
      <h2>More results</h2>
      <p role="status">These have prices from fewer than 3 retailers, so they are shown last.</p>
      <div className="pw-results-grid">{leastRows.map(p =>
        <ProductCard key={p.id} product={p} saved={isWishlisted(p.id)} onSave={toggleWishlist} searchQuery={query} onOpen={remember} />
      )}</div>
    </>}
    {!loading && !rows.length && !leastRows.length && <>
      {(brand || category || retailer || budget > 0) && pool.length > 0
        ? <p role="status">No products match these filters. Adjust or clear filters to see results.</p>
        : <><p role="status">No matching products found.</p><SearchFallback query={query} products={[]} />
          <p>Try a popular search: {popularSearches.map((term, index) => <span key={term}>{index > 0 && ' · '}<button type="button" className="underline" onClick={() => setParams({ q: term })}>{term}</button></span>)}</p></>}
    </>}
  </section>;
}
