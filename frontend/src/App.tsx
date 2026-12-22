import React, { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, MotionConfig } from 'framer-motion';

import { PriceProvider } from './context/PriceContext';
import { useCatalogue } from './hooks/useCatalogue';
import type { Product } from './types';
import { removePriceAlert, savePriceAlert } from './utils/priceAlerts';

// Context & Hooks
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './hooks/useAuth';
import { useWishlist } from './hooks/useWishlist';
import { usePriceTracker, PriceTrackerProvider } from './hooks/usePriceTracker';

// Core Above-The-Fold Shell
import { Navbar } from './components/Navbar';
import { ScrollToTop } from './components/ScrollToTop';
import { Footer } from './components/Footer';
import { AppErrorBoundary } from './components/AppErrorBoundary';

// Lazy-Loaded Routes & Interactive Modals/Drawers
const DiscoveryHomePage = lazy(() =>
  import('./pages/DiscoveryHomePage').then((m) => ({ default: m.DiscoveryHomePage }))
);
const SearchResultsPage = lazy(() => import('./pages/SearchResultsPage').then(m => ({ default: m.SearchResultsPage })));
const IngredientCheckerPage = lazy(() => import('./pages/IngredientCheckerPage').then(m => ({ default: m.IngredientCheckerPage })));
const CouponOffersPage = lazy(() => import('./pages/CouponOffersPage').then(m => ({ default: m.CouponOffersPage })));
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
const PriceAlertDrawer = lazy(() =>
  import('./components/PriceAlertDrawer').then((m) => ({ default: m.PriceAlertDrawer }))
);

const RouteLoadingFallback = (
  <div className="min-h-[50vh] flex items-center justify-center p-12 text-xs text-olive-700">
    Loading page…
  </div>
);

export const AppContent: React.FC = () => {
  const { products: PRODUCTS_DATA, liveFeedError, isLiveLoaded, liveSnapshotCounts, liveUpdatedLabel } = useCatalogue();
  const { isAuthModalOpen } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Modal & Drawer State
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [isWishlistOpen, setIsWishlistOpen] = useState(false);
  const [isPriceAlertDrawerOpen, setIsPriceAlertDrawerOpen] = useState(false);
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
      el.scrollIntoView();
    } else navigate(`/#${sectionId}`);
  };

  const priceFeedStatus = (
    <p role="status" className="price-feed-status text-sm text-amber-900">
      {liveFeedError ?? (isLiveLoaded
        ? `${liveSnapshotCounts?.totalOffers ? 'Price feed checked' : 'Price feed empty'}${liveUpdatedLabel ? ` · ${liveUpdatedLabel}` : ''}: ${liveSnapshotCounts?.scrapedSuccessCount ?? 0} scraped-success, ${liveSnapshotCounts?.preservedCount ?? 0} preserved, ${liveSnapshotCounts?.fallbackCount ?? 0} catalogue fallback offers. Retailer entries: ${Object.entries(liveSnapshotCounts?.retailerCounts ?? {}).map(([retailer, count]) => `${retailer} ${count}`).join(', ') || 'none'}.`
        : 'Checking the price feed… catalogue prices are not verified live prices.')}
    </p>
  );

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
          setIsPriceAlertDrawerOpen(true);
        }}
        onOpenSearch={() => {
          setSearchInitialQuery('');
          navigate('/search');
        }}
        onOpenScanner={() => setIsScannerOpen(true)}
        onOpenAssistant={() => setIsAssistantOpen(true)}
      />
      {location.pathname !== '/' && <div className="mx-auto mt-3 w-full max-w-7xl px-4">{priceFeedStatus}</div>}
      <Suspense fallback={null}>
        <PriceAlertDrawer
          open={isPriceAlertDrawerOpen}
          onClose={() => setIsPriceAlertDrawerOpen(false)}
          onRemoveAlert={stopTracking}
        />
      </Suspense>

      {/* Dynamic Route View */}
      <main id="main-content" tabIndex={-1} className="route-content">
        <Suspense fallback={RouteLoadingFallback}>
          <Routes>
            <Route
              path="/"
              element={
                <DiscoveryHomePage
                  toggleWishlist={toggleWishlist}
                  isWishlisted={isWishlisted}
                  onOpenUniversalSearch={(q) => {
                    setSearchInitialQuery(q || '');
                    navigate('/search?q=' + encodeURIComponent(q || ''));
                  }}
                />
              }
            />

            <Route path="/search" element={<SearchResultsPage />} /><Route path="/ingredients" element={<IngredientCheckerPage />} /><Route path="/offers" element={<CouponOffersPage />} /><Route path="/product/:slugOrId" element={<ProductDetailPage />} />
            <Route path="/compare" element={<CompareProductsPage />} />
            <Route path="/watchlist" element={<WatchlistPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/routines" element={<RoutinesPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
        {location.pathname === '/' && <details className="home-feed">
          <summary>Price feed details</summary>
          {priceFeedStatus}
        </details>}
      </main>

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
                savePriceAlert({
                  id: trackingProductForModal.id,
                  productId: trackingProductForModal.id,
                  productName: trackingProductForModal.name,
                  brand: trackingProductForModal.brand,
                  image: trackingProductForModal.image,
                  targetPrice: Math.round(target),
                  lastPrice: trackingProductForModal.price,
                  updatedAt: new Date().toISOString(),
                });
              }}
              onRemoveTracking={() => {
                stopTracking(trackingProductForModal.id);
                removePriceAlert(trackingProductForModal.id);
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
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <ScrollToTop />
        <AuthProvider>
          <PriceProvider>
            <PriceTrackerProvider>
              <AppErrorBoundary><AppContent /></AppErrorBoundary>
            </PriceTrackerProvider>
          </PriceProvider>
        </AuthProvider>
      </BrowserRouter>
    </MotionConfig>
  );
};

export default App;

