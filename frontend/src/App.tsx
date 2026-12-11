import React, { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, MotionConfig } from 'framer-motion';

import { PriceProvider } from './context/PriceContext';
import { useCatalogue } from './hooks/useCatalogue';
import type { Product, ProductCategory, Subcategory } from './types';

// Context & Hooks
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './hooks/useAuth';
import { useWishlist } from './hooks/useWishlist';
import { usePriceTracker, PriceTrackerProvider } from './hooks/usePriceTracker';

// Core Above-The-Fold Shell
import { Navbar } from './components/Navbar';
import { ScrollToTop } from './components/ScrollToTop';
import { Footer } from './components/Footer';
import { LuxuryInteractions } from './components/LuxuryInteractions';
import { DiscoveryHomePage } from './pages/DiscoveryHomePage';

// Lazy-Loaded Routes & Interactive Modals/Drawers
const SearchResultsPage = lazy(() => import('./pages/SearchResultsPage').then(m => ({ default: m.SearchResultsPage })));
const ProductDetailPage = lazy(() =>
  import('./pages/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage }))
);
const CompareProductsPage = lazy(() =>
  import('./pages/CompareProductsPage').then((m) => ({ default: m.CompareProductsPage }))
);
const WatchlistPage = lazy(() =>
  import('./pages/WatchlistPage').then((m) => ({ default: m.WatchlistPage }))
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const RoutinesPage = lazy(() =>
  import('./pages/RoutinesPage').then((m) => ({ default: m.RoutinesPage }))
);
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage }))
);
const WishlistDrawer = lazy(() =>
  import('./components/WishlistDrawer').then((m) => ({ default: m.WishlistDrawer }))
);
const ProductDetailModal = lazy(() =>
  import('./components/ProductDetailModal').then((m) => ({ default: m.ProductDetailModal }))
);
const PriceTrackingModal = lazy(() =>
  import('./components/PriceTrackingModal').then((m) => ({ default: m.PriceTrackingModal }))
);
const UniversalSearchModal = lazy(() =>
  import('./components/UniversalSearchModal').then((m) => ({ default: m.UniversalSearchModal }))
);
const AuthModal = lazy(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const BarcodeScannerModal = lazy(() =>
  import('./components/BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal }))
);
const BeautyAssistantDrawer = lazy(() =>
  import('./components/BeautyAssistantDrawer').then((m) => ({ default: m.BeautyAssistantDrawer }))
);

const RouteLoadingFallback = (
  <div className="min-h-[50vh] flex items-center justify-center p-12 text-xs text-olive-700">
    Loading page…
  </div>
);

export const AppContent: React.FC = () => {
  const { products: PRODUCTS_DATA } = useCatalogue();
  const { isAuthModalOpen } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Navigation & Filter State
  const [activeCategory, setActiveCategory] = useState<ProductCategory | 'all'>('all');
  const [activeSubcategory, setActiveSubcategory] = useState<Subcategory | 'all'>('all');

  // Modal & Drawer State
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [isWishlistOpen, setIsWishlistOpen] = useState(false);
  const [wishlistDrawerTab, setWishlistDrawerTab] = useState<'watchlist' | 'alerts'>('watchlist');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchInitialQuery, setSearchInitialQuery] = useState('');

  // Restore universal search grid when navigating back to /?search=<query>
  useEffect(() => {
    if (location.pathname !== '/') return;
    const params = new URLSearchParams(location.search);
    const searchParam = params.get('search');
    if (searchParam && searchParam.trim()) {
      void Promise.resolve().then(() => {
        setSearchInitialQuery(searchParam.trim());
        navigate('/search?q=' + encodeURIComponent(searchParam.trim()));
      });
    }
  }, [location.pathname, location.search]);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  const [trackingProductForModal, setTrackingProductForModal] = useState<Product | null>(null);

  // Hooks
  const { wishlist, toggleWishlist, isWishlisted, clearWishlist, wishlistCount } = useWishlist();
  const {
    unreadAlertCount,
    activeTargetHitCount,
    getTrackedRecord,
    startTracking,
    stopTracking,
  } = usePriceTracker();

  const handleSelectAlternativeProduct = (productId: string) => {
    const target = PRODUCTS_DATA.find((p) => p.id === productId);
    if (target) {
      setSelectedProduct(target);
    }
  };

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    } else navigate(`/#${sectionId}`);
  };

  return (
    <div className="min-h-screen bg-ivory text-espresso-900 font-sans selection:bg-rose-200 selection:text-espresso-950 flex flex-col justify-between">
      {/* Global Navigation Header */}
      <Navbar
        wishlistCount={wishlistCount}
        unreadAlertCount={unreadAlertCount + activeTargetHitCount}
        onOpenWishlist={() => {
          setWishlistDrawerTab('watchlist');
          setIsWishlistOpen(true);
        }}
        onOpenPriceAlerts={() => {
          setWishlistDrawerTab('alerts');
          setIsWishlistOpen(true);
        }}
        onOpenSearch={() => {
          setSearchInitialQuery('');
          navigate('/search');
        }}
        onOpenScanner={() => setIsScannerOpen(true)}
        onOpenAssistant={() => setIsAssistantOpen(true)}
        onSelectCategory={(cat) => {
          setActiveCategory(cat);
          setActiveSubcategory('all');
        }}
        onScrollToSection={scrollToSection}
        activeCategory={activeCategory}
      />

      {/* Dynamic Route View */}
      <div className="flex-1 pt-[var(--site-header-height,5rem)]">
        <Suspense fallback={RouteLoadingFallback}>
          <Routes>
            <Route
              path="/"
              element={
                <DiscoveryHomePage
                  wishlist={wishlist}
                  toggleWishlist={toggleWishlist}
                  isWishlisted={isWishlisted}
                  onSelectProduct={(p) => {
                    const route = p.slug || p.id;
                    try { sessionStorage.setItem(`pricewise:search-product:${route}`, JSON.stringify(p)); } catch { /* Router state still carries the product. */ }
                    navigate(`/product/${route}`, { state: { product: p, fromDiscovery: true } });
                  }}
                  activeCategory={activeCategory}
                  setActiveCategory={setActiveCategory}
                  activeSubcategory={activeSubcategory}
                  setActiveSubcategory={setActiveSubcategory}
                  onOpenUniversalSearch={(q) => {
                    setSearchInitialQuery(q || '');
                    navigate('/search?q=' + encodeURIComponent(q || ''));
                  }}
                  onOpenPriceTracker={(p) => setTrackingProductForModal(p)}
                />
              }
            />

            <Route path="/search" element={<SearchResultsPage />} /><Route path="/product/:slugOrId" element={<ProductDetailPage />} />
            <Route path="/compare" element={<CompareProductsPage />} />
            <Route path="/watchlist" element={<WatchlistPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/routines" element={<RoutinesPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </div>

      {/* Slide-out Wishlist & Price Alerts Drawer */}
      <AnimatePresence>
        {isWishlistOpen && (
          <Suspense fallback={null}>
            <WishlistDrawer
              isOpen={isWishlistOpen}
              onClose={() => setIsWishlistOpen(false)}
              initialTab={wishlistDrawerTab}
              wishlistIds={wishlist}
              allProducts={PRODUCTS_DATA}
              onRemoveFromWishlist={toggleWishlist}
              onClearWishlist={clearWishlist}
              onViewProduct={(p) => {
                setIsWishlistOpen(false);
                navigate(`/product/${p.slug || p.id}`);
              }}
              onExploreProducts={() => {
                setIsWishlistOpen(false);
                scrollToSection('catalog');
              }}
              onOpenPriceTrackerModal={(p) => setTrackingProductForModal(p)}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* 5-Store Universal Quick-Compare Search Modal */}
      <AnimatePresence>
        {isSearchOpen && (
          <Suspense fallback={null}>
            <UniversalSearchModal
              isOpen={isSearchOpen}
              onClose={() => setIsSearchOpen(false)}
              initialQuery={searchInitialQuery}
              onSelectProduct={(p) => {
                const route = p.slug || p.id;
                try { sessionStorage.setItem(`pricewise:search-product:${route}`, JSON.stringify(p)); } catch { /* Router state still carries the product. */ }
                setIsSearchOpen(false);
                navigate(`/product/${route}`, { state: { product: p, fromDiscovery: true } });
              }}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Price-Drop Alert & Target Price Modal */}
      <AnimatePresence>
        {trackingProductForModal && (
          <Suspense fallback={null}>
            <PriceTrackingModal
              isOpen={Boolean(trackingProductForModal)}
              onClose={() => setTrackingProductForModal(null)}
              product={trackingProductForModal}
              existingRecord={getTrackedRecord(trackingProductForModal.id)}
              onSaveTarget={(target, note) => {
                startTracking(trackingProductForModal.id, target, note);
              }}
              onRemoveTracking={() => {
                stopTracking(trackingProductForModal.id);
              }}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Quick Product Detail Modal (for comparison triggers) */}
      <AnimatePresence>
        {selectedProduct && (
          <Suspense fallback={null}>
            <ProductDetailModal
              product={
                PRODUCTS_DATA.find((product) => product.id === selectedProduct.id) ||
                selectedProduct
              }
              onClose={() => setSelectedProduct(null)}
              isWishlisted={isWishlisted(selectedProduct.id)}
              onToggleWishlist={toggleWishlist}
              onSelectAlternative={handleSelectAlternativeProduct}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Auth Modal (Sign In / Register) */}
      {isAuthModalOpen && (
        <Suspense fallback={null}>
          <AuthModal />
        </Suspense>
      )}

      {/* On-Device ZXing Barcode Scanner Modal */}
      {isScannerOpen && (
        <Suspense fallback={null}>
          <BarcodeScannerModal
            isOpen={isScannerOpen}
            onClose={() => setIsScannerOpen(false)}
          />
        </Suspense>
      )}

      {/* Local Rule-Based AI Beauty Assistant Drawer */}
      {isAssistantOpen && (
        <Suspense fallback={null}>
          <BeautyAssistantDrawer
            isOpen={isAssistantOpen}
            onClose={() => setIsAssistantOpen(false)}
          />
        </Suspense>
      )}

      {/* Global Editorial Footer */}
      <Footer />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <MotionConfig reducedMotion="user">
        <LuxuryInteractions />
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <ScrollToTop />
        <AuthProvider>
          <PriceProvider>
            <PriceTrackerProvider>
              <AppContent />
            </PriceTrackerProvider>
          </PriceProvider>
        </AuthProvider>
      </BrowserRouter>
    </MotionConfig>
  );
};

export default App;

