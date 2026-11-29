import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@/context/AuthContext';
import { PriceProvider } from '@/context/PriceContext';
import { SmoothScrollProvider } from '@/context/SmoothScrollContext';
import { WishlistProvider } from '@/context/WishlistContext';
import { MainLayout } from '@/layouts/MainLayout';
import { HomePage } from '@/pages/HomePage';

const DiscoverPage = lazy(() =>
  import('@/pages/DiscoverPage').then((m) => ({ default: m.DiscoverPage }))
);
const ProductComparisonPage = lazy(() =>
  import('@/pages/ProductComparisonPage').then((m) => ({ default: m.ProductComparisonPage }))
);
const WishlistPage = lazy(() =>
  import('@/pages/WishlistPage').then((m) => ({ default: m.WishlistPage }))
);
const DealsPage = lazy(() =>
  import('@/pages/DealsPage').then((m) => ({ default: m.DealsPage }))
);
const DupesPage = lazy(() =>
  import('@/pages/DupesPage').then((m) => ({ default: m.DupesPage }))
);
const ProfilePage = lazy(() =>
  import('@/pages/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);

function RouteFallback() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center bg-[#F5F0EB] text-xs font-medium tracking-[0.18em] text-[#49353D] uppercase">
      Loading editorial view...
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <AuthProvider>
        <WishlistProvider>
          <PriceProvider>
            <SmoothScrollProvider>
              <Suspense fallback={<RouteFallback />}>
                <Routes>
                  <Route element={<MainLayout />}>
                    <Route path="/" element={<HomePage />} />
                    <Route path="/discover" element={<DiscoverPage />} />
                    <Route path="/product/:slug" element={<ProductComparisonPage />} />
                    <Route path="/wishlist" element={<WishlistPage />} />
                    <Route path="/deals" element={<DealsPage />} />
                    <Route path="/dupes" element={<DupesPage />} />
                    <Route path="/profile" element={<ProfilePage />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Route>
                </Routes>
              </Suspense>
            </SmoothScrollProvider>
          </PriceProvider>
        </WishlistProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
