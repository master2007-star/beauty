import { useMemo, useState } from 'react';
import { Copy, ExternalLink, Search, Sparkles } from 'lucide-react';
import { useCatalogue } from '../hooks/useCatalogue';
import { aggregateCouponOffers, filterCouponOffers } from '../lib/couponOffers';

export function CouponOffersPage() {
  const { products } = useCatalogue();
  const [retailer, setRetailer] = useState('all');
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState('');
  const [copyError, setCopyError] = useState('');
  const offers = useMemo(() => aggregateCouponOffers(products), [products]);
  const visible = useMemo(() => filterCouponOffers(offers, { retailer, category, query }), [offers, retailer, category, query]);
  const retailers = [...new Set(offers.map(item => item.retailer))].sort();
  const categories = [...new Set(offers.map(item => item.category))].sort();
  const copy = async (code: string, id: string) => {
    setCopyError('');
    try { await navigator.clipboard.writeText(code); setCopied(id); window.setTimeout(() => setCopied(''), 1800); } catch { setCopied(''); setCopyError('Could not copy the code. Select and copy it manually.'); }
  };
  return <div className="mx-auto max-w-6xl space-y-8 px-4 py-10 sm:px-6">
    <header className="page-intro">
      <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-olive-700"><Sparkles className="h-4 w-4 text-terracotta-500" /> the offer edit</div>
      <h1 className="mt-2 font-editorial text-4xl font-bold text-olive-950 sm:text-5xl">Offers, with the <em>fine print.</em></h1>
      <p className="mt-3 max-w-2xl text-sm text-olive-700">A transparent index of offer details already in our product catalogue. Catalogue entries may be demo or unverified—not confirmed active retailer promotions.</p>
    </header>
    <section className="grid gap-3 rounded-3xl border border-olive-200 bg-white p-4 shadow-luxury-card md:grid-cols-[1fr_auto_auto]">
      <label className="relative"><span className="sr-only">Search offers</span><Search className="absolute left-3 top-3 h-4 w-4 text-olive-500" /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search retailer, product, code…" className="w-full rounded-xl border border-olive-200 py-2.5 pl-9 pr-3 text-sm" /></label>
      <label className="text-xs font-bold text-olive-700">Retailer<select aria-label="Filter by retailer" value={retailer} onChange={e => setRetailer(e.target.value)} className="mt-1 block w-full rounded-xl border border-olive-200 bg-white px-3 py-2.5 text-sm">{['all', ...retailers].map(x => <option key={x} value={x}>{x === 'all' ? 'All retailers' : x}</option>)}</select></label>
      <label className="text-xs font-bold text-olive-700">Category<select aria-label="Filter by category" value={category} onChange={e => setCategory(e.target.value)} className="mt-1 block w-full rounded-xl border border-olive-200 bg-white px-3 py-2.5 text-sm">{['all', ...categories].map(x => <option key={x} value={x}>{x === 'all' ? 'All categories' : x}</option>)}</select></label>
    </section>
     {visible.length === 0 ? <section className="rounded-3xl border border-dashed border-olive-300 bg-ivory-100 p-10 text-center"><h2 className="font-editorial text-2xl font-bold text-olive-950">No offer details to show.</h2><p className="mt-2 text-sm text-olive-700">{offers.length === 0 ? 'We don’t invent coupon codes or retailer promotions. Check back when sourced offer data is available.' : 'No catalogue records match these filters. Try another search or clear the filters.'}</p>{offers.length > 0 && <button type="button" onClick={() => { setQuery(''); setRetailer('all'); setCategory('all'); }} className="mt-4 rounded-lg border border-olive-300 bg-white px-4 py-2 text-sm font-bold text-olive-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive-700">Clear filters</button>}</section> :
      <section aria-label="Catalogue offer records" className="grid gap-4 md:grid-cols-2">{visible.map(offer => <article key={offer.id} className="rounded-3xl border border-olive-200 bg-white p-5 shadow-luxury-card">
        <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-wider text-terracotta-600">{offer.retailer} · {offer.category}</p><h2 className="mt-2 font-editorial text-xl font-bold text-olive-950">{offer.product}</h2></div><span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-bold uppercase text-amber-900">Unverified record</span></div>
         {offer.code ? <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-ivory-100 p-3"><div className="min-w-0"><p className="text-[10px] font-bold uppercase text-olive-600">Code in catalogue</p><code className="break-all font-bold text-olive-950">{offer.code}</code></div><button type="button" onClick={() => void copy(offer.code!, offer.id)} className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-olive-200 bg-white px-3 py-2 text-xs font-bold text-olive-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive-700"><Copy size={14} />{copied === offer.id ? 'Copied' : 'Copy'}</button></div> : <p className="mt-4 rounded-xl bg-ivory-100 p-3 text-sm text-olive-800">No code recorded — review retailer terms directly.</p>}
         {copied === offer.id && <p role="status" className="sr-only">Code copied.</p>}
        {offer.price !== undefined && offer.discount !== undefined && <p className="mt-3 text-xs text-olive-700">Catalogue arithmetic only: ₹{offer.price} listed price − ₹{offer.discount} recorded discount = <strong>₹{Math.max(0, offer.price - offer.discount)}</strong> before shipping/eligibility. Not a verified checkout price.</p>}
        <dl className="mt-4 grid gap-2 text-xs text-olive-700"><div><dt className="inline font-bold">Terms: </dt><dd className="inline">{offer.terms || 'Not recorded'}</dd></div><div><dt className="inline font-bold">Expiry: </dt><dd className="inline">{offer.expiry || 'Not recorded'}</dd></div><div><dt className="inline font-bold">Source: </dt><dd className="inline">{offer.source}</dd></div><div><dt className="inline font-bold">Checked at: </dt><dd className="inline">{offer.checkedAt || 'Not recorded'}</dd></div></dl>
        <a href={offer.url} target="_blank" rel="noreferrer" className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-olive-800 underline decoration-terracotta-400 underline-offset-4">View retailer listing <ExternalLink size={14} /></a>
       </article>)}</section>}
     {copyError && <p role="status" className="text-sm text-red-700">{copyError}</p>}
  </div>;
}
