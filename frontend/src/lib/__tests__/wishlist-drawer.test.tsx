import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { WishlistDrawer } from '../../components/WishlistDrawer';
import { PRODUCTS_DATA } from '../../data/products';
import { PriceProvider } from '../../context/PriceContext';
import { AuthProvider } from '../../context/AuthContext';
import { PriceTrackerProvider } from '../../hooks/usePriceTracker';

describe('WishlistDrawer price transparency', () => {
  it('does not describe a saved catalogue price as live-verified', () => {
    const product = { ...PRODUCTS_DATA[0], price: 500, storeOffers: [] };
    render(
      <MemoryRouter>
        <AuthProvider>
          <PriceProvider>
            <PriceTrackerProvider>
            <WishlistDrawer
            isOpen
            onClose={() => {}}
            wishlistIds={[product.id]}
            allProducts={[product]}
            onRemoveFromWishlist={() => {}}
            onClearWishlist={() => {}}
            onViewProduct={() => {}}
            onExploreProducts={() => {}}
            initialTab="watchlist"
            />
            </PriceTrackerProvider>
          </PriceProvider>
        </AuthProvider>
      </MemoryRouter>
    );

    expect(screen.getAllByText('₹500').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Verified live price/i)).not.toBeInTheDocument();
  });
});
