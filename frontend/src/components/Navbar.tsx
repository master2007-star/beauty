import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Heart, Menu, ScanBarcode, Search, User, X } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';

interface NavbarProps {
  wishlistCount: number;
  unreadAlertCount: number;
  onOpenWishlist: () => void;
  onOpenPriceAlerts: () => void;
  onOpenSearch: () => void;
  onOpenScanner: () => void;
  onOpenAssistant: () => void;
}

export function Navbar({ wishlistCount, unreadAlertCount, onOpenWishlist, onOpenPriceAlerts, onOpenSearch, onOpenScanner, onOpenAssistant }: NavbarProps) {
  const { user, openAuthModal } = useAuth();
  const location = useLocation();
  const header = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const scroll = () => setScrolled(window.scrollY > 24);
    scroll();
    window.addEventListener('scroll', scroll, { passive: true });
    return () => window.removeEventListener('scroll', scroll);
  }, []);
  useEffect(() => { setOpen(false); }, [location]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!header.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); toggle.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  return <>
    <a href="#main-content" className="pw-skip">Skip to content</a>
    <header ref={header} className={`pw-navbar ${scrolled ? 'is-scrolled' : ''}`}>
      <Link to="/" className="pw-logo" aria-label="PriceWise home">pricewise</Link>
      <nav className="pw-desktop-nav" aria-label="Main navigation">
        <Link to="/#catalog">the edit</Link><Link to="/#categories">categories</Link><Link to="/ingredients">ingredients</Link><Link to="/routines">routines</Link><Link to="/offers">offers</Link>
      </nav>
      <div className="pw-nav-actions">
        <button className="nav-search" onClick={onOpenSearch} aria-label="Search products"><Search size={18} /><span>search</span></button>
        <button onClick={onOpenScanner} aria-label="Scan a barcode"><ScanBarcode size={18} /><span>scan</span></button>
        <button onClick={onOpenWishlist} aria-label={`Wishlist, ${wishlistCount} saved`}><Heart size={19} />{wishlistCount > 0 && <small>{wishlistCount}</small>}</button>
        <Link to="/profile" aria-label="Your profile"><User size={19} /></Link>
        <button ref={toggle} aria-label={open ? 'Close menu' : 'Open menu'} aria-controls="site-menu" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X size={19} /> : <Menu size={20} />}</button>
      </div>
      {open && <nav className="site-menu" id="site-menu" aria-label="More navigation" onClick={() => setOpen(false)}>
        <Link to="/#categories">categories</Link><Link to="/#brands">brands</Link><Link to="/#about">our approach</Link>
        <Link to="/compare">compare products</Link><Link to="/ingredients">ingredient checker</Link><Link to="/offers">offers & coupons</Link><Link to="/routines">my routines</Link><Link to="/watchlist">watchlist</Link>
        <button onClick={onOpenPriceAlerts}>price alerts {unreadAlertCount > 0 && <span>({unreadAlertCount})</span>}</button>
        <button onClick={onOpenScanner}>scan a barcode</button><button onClick={onOpenAssistant}>beauty assistant</button>
        {user ? <Link to="/profile">my account</Link> : <button onClick={() => openAuthModal('login')}>sign in</button>}
      </nav>}
    </header>
  </>;
}
