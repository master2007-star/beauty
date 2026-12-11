import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Diamond, Heart, Search, User, ShoppingBag, Home, Scale, Bell } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import type { ProductCategory } from '../types';
interface NavbarProps {
  wishlistCount: number; unreadAlertCount?: number; onOpenWishlist: () => void;
  onOpenPriceAlerts?: () => void; onSelectCategory?: (category: ProductCategory | 'all') => void;
  onScrollToSection?: (sectionId: string) => void; onOpenSearch?: () => void;
  onOpenScanner?: () => void; onOpenAssistant?: () => void; activeCategory?: ProductCategory | 'all';
}
export function Navbar({wishlistCount,onOpenWishlist,onOpenSearch,onScrollToSection,onOpenPriceAlerts,unreadAlertCount=0}:NavbarProps) {
  const {user,openAuthModal}=useAuth();
  const [scrolled,setScrolled]=useState(false);
  useEffect(()=>{ const scroll=()=>setScrolled(window.scrollY>16); scroll();window.addEventListener('scroll',scroll,{passive:true});return()=>window.removeEventListener('scroll',scroll);},[]);
  return <>
    <a href="#main-content" className="pw-skip">Skip to content</a>
    <header className={`pw-navbar ${scrolled?'is-scrolled':''}`}>
      <Link to="/" className="pw-logo"><Diamond size={25} strokeWidth={1} aria-hidden="true" />PriceWise<span>BEAUTY, WISELY.</span></Link>
      <nav className="pw-desktop-nav" aria-label="Main navigation"><Link to="/">Home</Link><button onClick={()=>onScrollToSection?.('brands')}>Brands</button><button onClick={()=>onScrollToSection?.('categories')}>Categories</button><button onClick={onOpenWishlist}>Favorites</button><button onClick={()=>onScrollToSection?.('about')}>About</button></nav>
      <div className="pw-nav-actions"><button aria-label="Search products" onClick={onOpenSearch}><Search size={20}/></button><button aria-label={`Favorites, ${wishlistCount} saved`} onClick={onOpenWishlist}><Heart size={20}/>{wishlistCount>0&&<small>{wishlistCount}</small>}</button><Link to="/profile" aria-label="Your profile"><User size={20}/></Link><Link to="/compare" aria-label="Compare products"><ShoppingBag size={20}/></Link><button className="pw-button pw-sign-in" onClick={()=>openAuthModal('login')}>{user?'Account':'Sign In'}</button></div>
    </header>
    <nav className="pw-bottom-nav" aria-label="Mobile navigation"><Link to="/"><Home size={20}/>Home</Link><button onClick={onOpenSearch}><Search size={20}/>Search</button><Link to="/compare"><Scale size={20}/>Compare</Link><button onClick={onOpenWishlist}><Heart size={20}/>Saved</button><Link to="/profile"><User size={20}/>Profile</Link></nav>
    {unreadAlertCount>0&&<button className="pw-alert-float" onClick={onOpenPriceAlerts} aria-label={`${unreadAlertCount} price alerts`}><Bell size={18}/>{unreadAlertCount}</button>}
  </>;
}
