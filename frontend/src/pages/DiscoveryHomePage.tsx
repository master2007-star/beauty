import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Heart } from 'lucide-react';
import { motion } from 'framer-motion';
import { useCatalogue } from '../hooks/useCatalogue';
import type { Product, ProductCategory, Subcategory } from '../types';
import { Hero } from '../components/Hero';
import { CategoryGrid } from '../components/CategoryGrid';
import { BeautyStory } from '../components/BeautyStory';
import { RecentlyViewed } from '../components/RecentlyViewed';
import { ProductImage } from '../components/ProductImage';
import { computeVerifiedDiscount, formatINR, getVerifiedLowestOffer, isVerifiedLiveOffer } from '../lib/validation';
interface DiscoveryHomePageProps {
  wishlist?:string[];toggleWishlist:(id:string)=>void;isWishlisted:(id:string)=>boolean;onSelectProduct:(p:Product)=>void;
  activeCategory:ProductCategory|'all';setActiveCategory:(cat:ProductCategory|'all')=>void;
  activeSubcategory:Subcategory|'all';setActiveSubcategory:(sub:Subcategory|'all')=>void;
  onOpenUniversalSearch?:(query?:string)=>void;onOpenPriceTracker?:(product:Product)=>void;
}
export function DiscoveryHomePage({toggleWishlist,isWishlisted,activeSubcategory,setActiveSubcategory}:DiscoveryHomePageProps) {
  const {products}=useCatalogue();const navigate=useNavigate();
  const featured=useMemo(()=>[...products].sort((a,b)=>Number(Boolean(getVerifiedLowestOffer(b.storeOffers)))-Number(Boolean(getVerifiedLowestOffer(a.storeOffers)))).slice(0,8),[products]);
  const search=(query='')=>navigate(`/search?q=${encodeURIComponent(query)}`);
  return <main id="main-content">
    <Hero spotlight={products[0]} onSearch={search} onExploreClick={()=>document.getElementById('catalog')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})} onDupesClick={()=>search('serum')} onOpenUniversalSearch={search}/>
    <section className="pw-brands" id="brands" aria-label="Explore beauty brands"><span className="pw-eyebrow">YOUR FAVOURITES. ONE DESTINATION.</span><div>{['Minimalist','M·A·C','LANEIGE','COSRX','Dot & Key','Charlotte Tilbury'].map(brand=><Link key={brand} to={`/search?q=${encodeURIComponent(brand)}`}>{brand}</Link>)}</div></section>
    <section className="pw-edit" id="catalog"><div className="pw-section-heading"><div><p className="pw-eyebrow">THE CONSIDERED BEAUTY EDIT</p><h2>Today’s Best Price <em>Comparisons.</em></h2><p>Same product. Same size. A clearer picture.</p></div><Link className="pw-text-link" to="/search">Discover all products <ArrowUpRight size={16}/></Link></div>
      <div className="pw-results-grid">{featured.map((p,i)=>{const best=getVerifiedLowestOffer(p.storeOffers);const discount=computeVerifiedDiscount(best?.price,best?.originalPrice);return <motion.article key={p.id} className="pw-edit-card" initial={{opacity:0,y:35}} whileInView={{opacity:1,y:0}} viewport={{once:true}} transition={{delay:(i%4)*.07}}>
        <button className="pw-save" onClick={()=>toggleWishlist(p.id)} aria-label={`Save ${p.name}`} aria-pressed={isWishlisted(p.id)}><Heart size={18} fill={isWishlisted(p.id)?'currentColor':'none'}/></button>
        <Link to={`/product/${p.slug||p.id}`} className="pw-edit-image"><ProductImage src={p.image} alt={p.name} className="w-full h-full object-contain" loading="lazy"/></Link>
        <div className="pw-edit-copy"><p className="pw-eyebrow">{p.brand}</p><Link to={`/product/${p.slug||p.id}`}><h3>{p.name}</h3></Link><p>{p.quantity}</p>
          <div className="pw-card-offers">{p.storeOffers.slice(0,3).map(o=><div key={o.storeId}><span>{o.storeName}</span><strong>{isVerifiedLiveOffer(o)?formatINR(o.price):'Price not verified'}</strong></div>)}</div>
          <div className="pw-edit-price">{best?<><span>{formatINR(best.price)}</span><small className="pw-best">Best Price</small>{discount&&<small className="pw-discount">−{discount.percent}%</small>}</>:<small>Awaiting exact-variant price check</small>}</div>
          <Link className="pw-text-link" to={`/product/${p.slug||p.id}`}>View more offers <ArrowUpRight size={16}/></Link>
        </div></motion.article>;})}</div>
    </section>
    <CategoryGrid selectedSubcategory={activeSubcategory} onSelectSubcategory={setActiveSubcategory}/>
    <BeautyStory/>
    <RecentlyViewed/>
  </main>;
}
