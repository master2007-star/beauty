import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, ArrowUpRight, Heart } from 'lucide-react';
import { motion } from 'framer-motion';
import { useCatalogue } from '../hooks/useCatalogue';
import { useWishlist } from '../hooks/useWishlist';
import { searchProductsLocal } from '../lib/matching';
import { searchUniversalProducts, convertWorkerSearchProduct } from '../lib/searchEngine';
import { getVerifiedLowestOffer, formatINR, computeVerifiedDiscount } from '../lib/validation';
import { ProductImage } from '../components/ProductImage';
import type { Product } from '../types';
export function SearchResultsPage() {
  const [params,setParams]=useSearchParams(); const query=params.get('q')||'';
  const [input,setInput]=useState(query); const [remote,setRemote]=useState<Product[]>([]);
  const [loading,setLoading]=useState(false);const [error,setError]=useState(false);
  const {products}=useCatalogue();const {isWishlisted,toggleWishlist}=useWishlist();
  useEffect(()=>{setInput(query);setRemote([]);setError(false);if(query.length<2)return;
    let active=true;const controller=new AbortController();setLoading(true);
    void searchUniversalProducts(query,{signal:controller.signal}).then(rows=>{if(active)setRemote(rows.map(convertWorkerSearchProduct));}).catch(()=>{if(active)setError(true);}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[query]);
  const pool=useMemo(()=>{
    const local=searchProductsLocal(products,query);const map=new Map<string,Product>();
    [...local,...remote].forEach(p=>{const key=`${p.brand}|${p.name}|${p.quantity}`.toLowerCase();if(!map.has(key))map.set(key,p);});return [...map.values()];
  },[products,remote,query]);
  const brand=params.get('brand')||'',category=params.get('category')||'',retailer=params.get('retailer')||'',budget=Number(params.get('price')||0),sort=params.get('sort')||'';
  const filter=(key:string,value:string)=>{const next=new URLSearchParams(params);if(value)next.set(key,value);else next.delete(key);setParams(next);};
  const rows=pool.filter(p=>(!brand||p.brand===brand)&&(!category||p.category===category)&&(!retailer||p.storeOffers.some(o=>o.storeName===retailer))&&(!budget||Boolean(getVerifiedLowestOffer(p.storeOffers)&&getVerifiedLowestOffer(p.storeOffers)!.price<=budget))).sort((a,b)=>{
    const ao=getVerifiedLowestOffer(a.storeOffers),bo=getVerifiedLowestOffer(b.storeOffers);
    if(sort==='price')return (ao?.price??Infinity)-(bo?.price??Infinity);
    if(sort==='discount')return (computeVerifiedDiscount(bo?.price,bo?.originalPrice)?.percent??-1)-(computeVerifiedDiscount(ao?.price,ao?.originalPrice)?.percent??-1);return 0;
  });
  const remember=(p:Product)=>{try{localStorage.setItem(`pricewise:search-product:${p.slug||p.id}`,JSON.stringify(p));}catch{/* Route state remains available. */}};
  return <main className="pw-results" id="main-content"><p className="pw-eyebrow">THE BEAUTY DIRECTORY</p><h1>{query?<>Discover <em>{query}.</em></>:<>Find your next <em>favourite.</em></>}</h1>
    <form className="pw-search" onSubmit={e=>{e.preventDefault();setParams(input.trim()?{q:input.trim()}:{});}} role="search"><Search size={20}/><label htmlFor="results-query" className="sr-only">Search all beauty</label><input id="results-query" value={input} onChange={e=>setInput(e.target.value)} placeholder="Sunscreen, vitamin C serum, lipstick…"/><button className="pw-button">Search</button></form>
    <div className="pw-filters">{[
      ['brand','Brand',[...new Set(pool.map(p=>p.brand))]],['category','Category',[...new Set(pool.map(p=>p.category))]],['retailer','Retailer',[...new Set(pool.flatMap(p=>p.storeOffers.map(o=>o.storeName)))]],
    ].map(([key,label,options])=><label key={key as string}>{label}<select value={params.get(key as string)||''} onChange={e=>filter(key as string,e.target.value)}><option value="">All {String(label).toLowerCase()}s</option>{(options as string[]).sort().map(option=><option key={option}>{option}</option>)}</select></label>)}
      <label>Price<select value={budget||''} onChange={e=>filter('price',e.target.value)}><option value="">Any verified price</option><option value="500">Under ₹500</option><option value="1000">Under ₹1,000</option><option value="2500">Under ₹2,500</option></select></label>
      <label>Sort<select value={sort} onChange={e=>filter('sort',e.target.value)}><option value="">Recommended</option><option value="price">Price: low to high</option><option value="discount">Highest discount</option></select></label>
    </div><p className="pw-result-status" role="status">{rows.length} products · {new Set(rows.map(p=>p.brand)).size} brands{loading?' · Checking more retailers…':''}{error?' · Live discovery is unavailable. Explore the catalogue below or search again.':''}</p>
    <div className="pw-results-grid">{rows.map(p=>{const best=getVerifiedLowestOffer(p.storeOffers);return <motion.article layout key={p.id} className="pw-edit-card"><button className="pw-save" onClick={()=>toggleWishlist(p.id)} aria-label={`Save ${p.name}`} aria-pressed={isWishlisted(p.id)}><Heart size={19} fill={isWishlisted(p.id)?'currentColor':'none'}/></button><Link onClick={()=>remember(p)} to={`/product/${p.slug||p.id}?q=${encodeURIComponent(p.brand+' '+p.name)}`} state={{product:p,fromDiscovery:true,searchQuery:query}}><div className="pw-edit-image"><ProductImage src={p.image} alt={p.name} className="w-full h-full object-contain" loading="lazy"/></div><div className="pw-edit-copy"><p className="pw-eyebrow">{p.brand}</p><h2>{p.name}</h2><p>{p.quantity}</p><div className="pw-edit-price">{best?<><span>{formatINR(best.price)}</span><small className="pw-best">Best Price</small></>:<small>Price not verified</small>}</div><span className="pw-text-link">View offers <ArrowUpRight size={16}/></span></div></Link></motion.article>;})}{loading&&rows.length===0&&Array.from({length:8},(_,i)=><div className="pw-skeleton" key={i}/>)}</div>
    {!loading&&rows.length===0&&<div className="pw-empty"><h2>A fresh start?</h2><p>Try a product type or clear your filters to discover more beauty.</p><button className="pw-button" onClick={()=>setParams(query?{q:query}:{})}>Clear filters</button></div>}
  </main>;
}
