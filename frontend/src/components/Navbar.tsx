import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { Sparkles, Heart, Search, Menu, X, Bell, User as UserIcon, LogOut, ScanBarcode, Bot } from 'lucide-react';
import { motion, AnimatePresence, useScroll, useSpring } from 'framer-motion';
import { useAuth } from '../hooks/useAuth';

import type { ProductCategory } from '../types';

interface NavbarProps {
  wishlistCount: number;
  unreadAlertCount?: number;
  onOpenWishlist: () => void;
  onOpenPriceAlerts?: () => void;
  onSelectCategory?: (category: ProductCategory | 'all') => void;
  onScrollToSection?: (sectionId: string) => void;
  onOpenSearch?: () => void;
  onOpenScanner?: () => void;
  onOpenAssistant?: () => void;
  activeCategory?: ProductCategory | 'all';
}

export const Navbar: React.FC<NavbarProps> = ({
  wishlistCount,
  unreadAlertCount = 0,
  onOpenWishlist,
  onOpenPriceAlerts,
  onSelectCategory,
  onScrollToSection,
  onOpenSearch,
  onOpenScanner,
  onOpenAssistant,
  activeCategory = 'all',
}) => {
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  const { user, openAuthModal, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { scrollYProgress } = useScroll();
  const scrollProgress = useSpring(scrollYProgress, { stiffness: 120, damping: 28, mass: 0.4 });

  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const measure = () => document.documentElement.style.setProperty('--site-header-height', `${header.getBoundingClientRect().height}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setUserDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleNavClick = (category: ProductCategory | 'all', sectionId: string) => {
    if (onSelectCategory && onScrollToSection) {
      onSelectCategory(category);
      if (location.pathname === '/') onScrollToSection(sectionId);
      else navigate(`/#${sectionId}`);
    } else {
      navigate(`/?category=${category}`);
    }
    setMobileMenuOpen(false);
  };

  return (
    <>
      <header
        ref={headerRef}
        className={`fixed top-0 left-0 right-0 z-40 transition-all duration-300 px-2 sm:px-4 ${
          isScrolled ? 'pt-2' : 'pt-3'
        }`}
      >
        <div
          className={`max-w-7xl mx-auto px-3 sm:px-6 rounded-2xl glass-panel transition-all duration-300 ${
            isScrolled ? 'py-2.5 shadow-luxury-card' : 'py-3 shadow-soft-lift'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            {/* Logo */}
            <Link
              to="/"
              onClick={() => {
                if (onSelectCategory && onScrollToSection) {
                  onSelectCategory('all');
                  onScrollToSection('hero');
                }
              }}
              className="text-left group flex items-center space-x-2 shrink-0 focus:outline-hidden"
            >
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-watermelon-500 via-watermelon-400 to-forest-700 flex items-center justify-center text-white font-serif font-bold text-base shadow-xs group-hover:scale-105 transition-transform shrink-0">
                P
              </div>
              <div className="min-w-0">
                <span className="font-editorial text-base sm:text-xl font-bold tracking-tight text-forest-900 block leading-none whitespace-nowrap">
                  PriceWise <span className="font-serif italic font-normal text-watermelon-500">India</span>
                </span>
                <span className="hidden sm:block text-[9px] tracking-widest uppercase text-forest-600 font-sans mt-0.5 whitespace-nowrap">
                  Universal INR Price Intelligence
                </span>
              </div>
            </Link>

            {/* Desktop Navigation */}
            <nav className="hidden lg:flex items-center space-x-4 xl:space-x-5">
              <button
                onClick={() => handleNavClick('all', 'catalog')}
                className={`text-sm tracking-wide font-medium whitespace-nowrap transition-colors hover:text-watermelon-600 ${
                  activeCategory === 'all' ? 'text-watermelon-600 font-semibold' : 'text-forest-800'
                }`}
              >
                Discover
              </button>

              <button
                onClick={() => handleNavClick('skincare', 'catalog')}
                className={`text-sm tracking-wide font-medium whitespace-nowrap transition-colors hover:text-watermelon-600 flex items-center space-x-1 ${
                  activeCategory === 'skincare' ? 'text-watermelon-600 font-semibold' : 'text-forest-800'
                }`}
              >
                <span>Skincare</span>
                <span className="w-1.5 h-1.5 rounded-full bg-lime-400 inline-block"></span>
              </button>

              <button
                onClick={() => handleNavClick('makeup', 'catalog')}
                className={`text-sm tracking-wide font-medium whitespace-nowrap transition-colors hover:text-watermelon-600 flex items-center space-x-1 ${
                  activeCategory === 'makeup' ? 'text-watermelon-600 font-semibold' : 'text-forest-800'
                }`}
              >
                <span>Makeup</span>
                <span className="w-1.5 h-1.5 rounded-full bg-watermelon-400 inline-block"></span>
              </button>

              <button
                onClick={() => onScrollToSection ? onScrollToSection('deals') : navigate('/#deals')}
                className="text-sm tracking-wide font-medium whitespace-nowrap text-forest-800 hover:text-watermelon-600 transition-colors"
              >
                Deals
              </button>

              <button
                onClick={() => onScrollToSection ? onScrollToSection('dupes') : navigate('/#dupes')}
                className="text-sm tracking-wide font-medium whitespace-nowrap text-forest-800 hover:text-watermelon-600 transition-colors flex items-center space-x-1"
              >
                <Sparkles className="w-3.5 h-3.5 text-watermelon-500" />
                <span>Dupes</span>
              </button>

              <Link
                to="/routines"
                className="text-sm tracking-wide font-medium whitespace-nowrap text-forest-800 hover:text-watermelon-600 transition-colors"
              >
                Routines
              </Link>

              <Link
                to="/compare"
                className="text-sm tracking-wide font-medium whitespace-nowrap text-forest-800 hover:text-watermelon-600 transition-colors"
              >
                Compare
              </Link>

              <Link
                to="/watchlist"
                className="text-sm tracking-wide font-medium whitespace-nowrap text-forest-800 hover:text-watermelon-600 transition-colors"
              >
                Watchlist
              </Link>
            </nav>

            {/* Actions: Search, Barcode Scanner, Assistant, Alerts, Wishlist, User Auth */}
            <div className="flex items-center space-x-1.5 sm:space-x-2.5 shrink-0">
              {onOpenSearch && (
                <button
                  onClick={onOpenSearch}
                  aria-label="Search beauty products"
                  className="p-2 sm:px-3 sm:py-1.5 rounded-full bg-white border border-rose-200/70 hover:border-rose-400 text-espresso-600 hover:text-rose-600 flex items-center space-x-2 transition-all shadow-xs group"
                >
                  <Search className="w-4 h-4 text-espresso-400 group-hover:text-rose-500 transition-colors" />
                  <span className="hidden lg:inline text-xs text-espresso-400 font-normal">Search...</span>
                </button>
              )}

              {onOpenScanner && (
                <button
                  type="button"
                  onClick={onOpenScanner}
                  aria-label="Scan barcode"
                  title="Scan barcode / GTIN locally"
                  className="hidden sm:inline-flex p-2 rounded-full bg-white border border-rose-200/70 hover:border-rose-400 text-espresso-700 hover:text-terracotta-600 transition-all shadow-xs"
                >
                  <ScanBarcode className="w-4 h-4" />
                </button>
              )}

              {onOpenAssistant && (
                <button
                  type="button"
                  onClick={onOpenAssistant}
                  aria-label="Open local AI beauty assistant"
                  title="Local rule-based beauty assistant"
                  className="hidden sm:inline-flex p-2 rounded-full bg-olive-800 border border-olive-900 hover:bg-olive-950 text-ivory transition-all shadow-xs"
                >
                  <Bot className="w-4 h-4" />
                </button>
              )}

              {/* Price Alerts Button with Badge */}
              {onOpenPriceAlerts ? (
                <button
                  type="button"
                  onClick={onOpenPriceAlerts}
                  aria-label="View price-drop alerts"
                  title="View active price alerts and target hit drops"
                  className="hidden sm:inline-flex relative p-2 rounded-full bg-white border border-rose-200/70 hover:border-rose-400 text-espresso-600 hover:text-rose-600 transition-all shadow-xs"
                >
                  <Bell className="w-4 h-4 text-espresso-600" />
                  {unreadAlertCount > 0 && (
                    <span className="absolute -top-1 -right-1 bg-rose-500 text-ivory text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center shadow-xs">
                      {unreadAlertCount}
                    </span>
                  )}
                </button>
              ) : (
                <Link
                  to="/watchlist"
                  aria-label="View price alerts"
                  className="hidden sm:inline-flex relative p-2 rounded-full bg-white border border-rose-200/70 hover:border-rose-400 text-espresso-600 hover:text-rose-600 transition-all shadow-xs"
                >
                  <Bell className="w-4 h-4 text-espresso-600" />
                  {unreadAlertCount > 0 && (
                    <span className="absolute -top-1 -right-1 bg-rose-500 text-ivory text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center shadow-xs">
                      {unreadAlertCount}
                    </span>
                  )}
                </Link>
              )}

              {/* Wishlist Drawer Button */}
              <button
                onClick={onOpenWishlist}
                aria-label="View saved wishlist"
                className="relative p-2 rounded-full bg-white border border-rose-200/70 hover:border-rose-400 text-espresso-600 hover:text-rose-600 transition-all shadow-xs"
              >
                <Heart className={`w-4 h-4 ${wishlistCount > 0 ? 'text-rose-500 fill-rose-500' : ''}`} />
                {wishlistCount > 0 && (
                  <motion.span
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    className="absolute -top-1 -right-1 bg-rose-500 text-ivory text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center shadow-xs"
                  >
                    {wishlistCount}
                  </motion.span>
                )}
              </button>

              {/* User Account Dropdown / Sign In Trigger */}
              {user ? (
                <div className="relative" ref={dropdownRef}>
                  <button
                    onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                    className="flex items-center space-x-1.5 p-1 sm:px-2 sm:py-1 rounded-full bg-white border border-rose-200 hover:border-rose-400 text-espresso-700 transition-all shadow-xs"
                    aria-label="User profile menu"
                  >
                    <div className="w-6 h-6 rounded-full bg-gradient-to-br from-rose-400 to-rose-600 text-ivory text-xs font-bold flex items-center justify-center">
                      {user.name ? user.name.charAt(0).toUpperCase() : 'U'}
                    </div>
                    <span className="hidden sm:inline text-xs font-medium max-w-[85px] truncate">
                      {user.name}
                    </span>
                  </button>

                  <AnimatePresence>
                    {userDropdownOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 10 }}
                        className="absolute right-0 mt-2 w-48 bg-ivory border border-rose-200/80 rounded-2xl shadow-xl py-2 z-50 glass-panel"
                      >
                        <div className="px-4 py-2 border-b border-rose-100/60">
                          <p className="text-xs font-semibold text-espresso-900 truncate">{user.name}</p>
                          <p className="text-[10px] text-espresso-500 truncate">{user.email}</p>
                        </div>
                        <Link
                          to="/profile"
                          onClick={() => setUserDropdownOpen(false)}
                          className="flex items-center space-x-2 px-4 py-2 text-xs text-espresso-700 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                        >
                          <UserIcon className="w-3.5 h-3.5" />
                          <span>Skin Profile</span>
                        </Link>
                        <Link
                          to="/routines"
                          onClick={() => setUserDropdownOpen(false)}
                          className="flex items-center space-x-2 px-4 py-2 text-xs text-espresso-700 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>My Routines</span>
                        </Link>
                        <Link
                          to="/watchlist"
                          onClick={() => setUserDropdownOpen(false)}
                          className="flex items-center space-x-2 px-4 py-2 text-xs text-espresso-700 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                        >
                          <Bell className="w-3.5 h-3.5" />
                          <span>Watchlist</span>
                        </Link>
                        <div className="border-t border-rose-100/60 mt-1 pt-1">
                          <button
                            onClick={() => {
                              setUserDropdownOpen(false);
                              logout();
                            }}
                            className="w-full flex items-center space-x-2 px-4 py-2 text-xs text-rose-600 hover:bg-rose-50 transition-colors"
                          >
                            <LogOut className="w-3.5 h-3.5" />
                            <span>Sign Out</span>
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ) : (
                <button
                  onClick={() => openAuthModal('login')}
                  className="px-2.5 sm:px-3 py-1.5 rounded-full bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-600 hover:to-rose-700 text-ivory text-[11px] sm:text-xs font-semibold shadow-xs hover:shadow-md transition-all flex items-center space-x-1 whitespace-nowrap shrink-0"
                >
                  <UserIcon className="hidden sm:inline w-3.5 h-3.5 shrink-0" />
                  <span>Sign In</span>
                </button>
              )}

              {/* Mobile Menu Button */}
              <button
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="p-2 lg:hidden text-espresso-700 hover:text-rose-600 focus:outline-hidden"
                aria-label="Toggle navigation menu"
              >
                {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
              </button>
            </div>
          </div>
        </div>
        <motion.div
          aria-hidden="true"
          className="max-w-7xl mx-auto mt-1 h-0.5 rounded-full bg-gradient-to-r from-watermelon-500 via-watermelon-400 to-lime-400 origin-left"
          style={{ scaleX: scrollProgress }}
        />
      </header>

      {/* Mobile Drawer Menu */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed inset-x-0 top-[var(--site-header-height,4.25rem)] max-h-[calc(100vh-4.25rem)] overflow-y-auto z-30 bg-ivory border-b border-rose-200 shadow-xl p-6 lg:hidden glass-panel"
          >
            <div className="flex flex-col space-y-3.5">
              <button
                onClick={() => handleNavClick('all', 'catalog')}
                className="text-left font-medium text-espresso-800 hover:text-rose-600 py-1"
              >
                Discover All Products
              </button>
              <button
                onClick={() => handleNavClick('skincare', 'catalog')}
                className="text-left font-medium text-espresso-800 hover:text-rose-600 py-1"
              >
                Skincare Collection
              </button>
              <button
                onClick={() => handleNavClick('makeup', 'catalog')}
                className="text-left font-medium text-espresso-800 hover:text-rose-600 py-1"
              >
                Makeup Collection
              </button>
              <Link
                to="/routines"
                onClick={() => setMobileMenuOpen(false)}
                className="text-left font-medium text-espresso-800 hover:text-rose-600 py-1"
              >
                Personalized Routines (AM/PM)
              </Link>
              <Link
                to="/profile"
                onClick={() => setMobileMenuOpen(false)}
                className="text-left font-medium text-espresso-800 hover:text-rose-600 py-1"
              >
                Skin Profile & Preferences
              </Link>
              <Link
                to="/compare"
                onClick={() => setMobileMenuOpen(false)}
                className="text-left font-medium text-espresso-800 hover:text-rose-600 py-1"
              >
                Compare Products (Side-by-Side)
              </Link>
              {onOpenScanner && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenScanner();
                  }}
                  className="text-left font-medium text-espresso-800 hover:text-rose-600 py-1"
                >
                  Scan Barcode / GTIN
                </button>
              )}
              {onOpenAssistant && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAssistant();
                  }}
                  className="text-left font-medium text-olive-900 hover:text-terracotta-600 py-1"
                >
                  AI Beauty Assistant (Local Rules)
                </button>
              )}
              <Link
                to="/watchlist"
                onClick={() => setMobileMenuOpen(false)}
                className="text-left font-medium text-espresso-800 hover:text-rose-600 py-1 flex items-center justify-between"
              >
                <span>Watchlist & Price Alerts</span>
                {unreadAlertCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500 text-ivory">
                    {unreadAlertCount}
                  </span>
                )}
              </Link>

              <div className="border-t border-rose-100 pt-3">
                {user ? (
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-semibold text-espresso-900">{user.name}</p>
                      <p className="text-[10px] text-espresso-500">{user.email}</p>
                    </div>
                    <button
                      onClick={() => {
                        setMobileMenuOpen(false);
                        logout();
                      }}
                      className="text-xs font-semibold text-rose-600 hover:underline"
                    >
                      Sign Out
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => {
                      setMobileMenuOpen(false);
                      openAuthModal('login');
                    }}
                    className="w-full py-2.5 rounded-xl bg-rose-500 text-ivory text-xs font-semibold text-center"
                  >
                    Sign In / Register
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
