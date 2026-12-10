import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BarcodeScannerModal } from '../../components/BarcodeScannerModal';
import { DealSection } from '../../components/DealSection';
import { LiveRetailerPriceComparison } from '../../components/LiveRetailerPriceComparison';
import { PriceHistoryPanel } from '../../components/PriceHistoryPanel';
import { ProductDetailModal } from '../../components/ProductDetailModal';
import { AuthProvider } from '../../context/AuthContext';
import { PriceProvider } from '../../context/PriceContext';
import { PRODUCTS_DATA } from '../../data/products';
import { PriceTrackerProvider, usePriceTracker } from '../../hooks/usePriceTracker';
import { db, upsertLocalWishlistRecord } from '../db';
import type { Product } from '../../types';

function AppTestProviders({ children }: { children: React.ReactNode }) {
  return (
    <MemoryRouter>
      <AuthProvider>
        <PriceProvider>
          <PriceTrackerProvider>{children}</PriceTrackerProvider>
        </PriceProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

function PriceTrackerHarness() {
  const tracker = usePriceTracker();
  return (
    <div>
      <span data-testid="tracked-count">{tracker.trackedProducts.length}</span>
      <span data-testid="alerts-count">{tracker.alerts.length}</span>
      <span data-testid="is-tracking-p1">{String(tracker.isTracking('prod-01'))}</span>
      <button type="button" onClick={() => tracker.startTracking('prod-01', 500, 'Alert test')}>
        Start Tracking
      </button>
      <button type="button" onClick={() => tracker.toggleAlertEnabled('prod-01')}>
        Toggle Pause
      </button>
      <button type="button" onClick={() => tracker.stopTracking('prod-01')}>
        Stop Tracking
      </button>
    </div>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Audit Regression Suite — Reactivity, Scanner Errors, Alerts & Honest UI', () => {
  it('keeps user observations out of verified history claims on LiveRetailerPriceComparison', async () => {
    const product = PRODUCTS_DATA.find((p) => p.id === 'prod-02')!;

    render(
      <AppTestProviders>
        <LiveRetailerPriceComparison
          product={product}
          productId={product.id}
          slug={product.slug || product.id}
          productName={product.name}
          brand={product.brand}
          targetVariant={product.quantity}
          fallbackOffers={product.storeOffers}
        />
        <PriceHistoryPanel productId={product.id} productName={product.name} />
      </AppTestProviders>
    );

    await waitFor(() => {
      expect(
        screen.getByText(/No historical observations in the 30-day window/i)
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Log Price Observation/i }));
    const priceInput = screen.getByPlaceholderText('e.g. 449');
    fireEvent.change(priceInput, { target: { value: '450' } });
    fireEvent.click(screen.getByRole('button', { name: /Save to IndexedDB/i }));

    await waitFor(() => {
      expect(screen.getByText(/Saved user observation \(₹450 at Nykaa\)/i)).toBeInTheDocument();
      expect(screen.getByText(/No historical observations in the 30-day window/i)).toBeInTheDocument();
      expect(screen.queryByText('Lowest Recorded')).not.toBeInTheDocument();
    });
  });

  it('imports local snapshot manually and filters mismatched Hyphen URL on Dot & Key', async () => {
    const prod01 = PRODUCTS_DATA.find((p) => p.id === 'prod-01')!;

    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        updatedAt: '2026-11-29T10:00:00.000Z',
        updatedLabel: '29 Nov 2026',
        products: {
          'prod-01': {
            productId: 'prod-01',
            brand: 'Dot & Key',
            productName: prod01.name,
            offers: [
              {
                storeId: 'nykaa',
                price: 459,
                originalPrice: 595,
                inStock: true,
                sourceType: 'cached',
                resolvedUrl: 'https://www.nykaa.com/dot-key-watermelon-cooling-sunscreen/p/14072071',
              },
              {
                storeId: 'tira',
                price: 199,
                inStock: true,
                sourceType: 'live',
                resolvedUrl:
                  'https://www.tirabeauty.com/product/hyphen-all-i-need-sunscreen-with-spf-50',
              },
            ],
          },
        },
      }),
    } as Response);

    render(
      <AppTestProviders>
        <LiveRetailerPriceComparison
          product={prod01}
          productId={prod01.id}
          slug={prod01.slug || prod01.id}
          productName={prod01.name}
          brand={prod01.brand}
          targetVariant={prod01.quantity}
          fallbackOffers={prod01.storeOffers}
        />
      </AppTestProviders>
    );

    fireEvent.click(screen.getByRole('button', { name: /Import Local Snapshot/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Imported validated local price snapshot/i)
      ).toBeInTheDocument();
    });
    expect(screen.queryByText('₹199')).not.toBeInTheDocument();
  });

  it('validates short barcodes and surfaces camera unsupported error cleanly in BarcodeScannerModal', async () => {
    const originalMedia = navigator.mediaDevices;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: undefined,
    });

    try {
      render(
        <AppTestProviders>
          <BarcodeScannerModal isOpen={true} onClose={() => {}} />
        </AppTestProviders>
      );

      const input = screen.getByPlaceholderText('e.g. 8906005274105');
      fireEvent.change(input, { target: { value: '123' } });
      fireEvent.submit(input.closest('form')!);

      expect(
        screen.getByText(/Enter a valid 8 to 14 digit EAN, UPC, or GTIN barcode/i)
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Start Camera Scan/i }));
      await waitFor(() => {
        expect(
          screen.getByText(/Camera access is not supported in this browser environment/i)
        ).toBeInTheDocument();
      });
    } finally {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: originalMedia,
      });
    }
  });

  it('does not trigger alerts from unverified catalogue prices, pauses/resumes alerts, and preserves wishlist on stopTracking', async () => {
    const notificationCalls: Array<{ title: string; body?: string }> = [];
    const OriginalNotification = globalThis.Notification;

    class MockNotification {
      static permission: NotificationPermission = 'granted';
      static requestPermission = vi.fn(async () => 'granted' as NotificationPermission);
      constructor(title: string, options?: NotificationOptions) {
        notificationCalls.push({ title, body: options?.body });
      }
    }

    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      value: MockNotification,
    });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });

    await upsertLocalWishlistRecord({
      productId: 'prod-01',
      addedAt: '2026-11-28T00:00:00.000Z',
      targetPrice: null,
      alertEnabled: false,
    });

    try {
      render(
        <AppTestProviders>
          <PriceTrackerHarness />
        </AppTestProviders>
      );

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Start Tracking/i }));
      });

      await waitFor(() => {
        expect(screen.getByTestId('is-tracking-p1').textContent).toBe('true');
        expect(screen.getByTestId('alerts-count').textContent).toBe('0');
      });
      expect(notificationCalls.length).toBe(0);

      // Re-saving same target with same lowest price should NOT create duplicate notifications
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Start Tracking/i }));
      });
      expect(screen.getByTestId('alerts-count').textContent).toBe('0');
      expect(notificationCalls.length).toBe(0);

      // Pause alert cleanly
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Toggle Pause/i }));
      });
      expect(screen.getByTestId('is-tracking-p1').textContent).toBe('false');

      await waitFor(async () => {
        const rec = await db.wishlist.get('prod-01');
        expect(rec?.alertEnabled).toBe(false);
      });

      // Stop tracking preserves wishlist record while clearing alert fields
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Stop Tracking/i }));
      });

      await waitFor(async () => {
        expect(screen.getByTestId('tracked-count').textContent).toBe('0');
        const rec = await db.wishlist.get('prod-01');
        expect(rec).toBeDefined();
        expect(rec?.alertEnabled).toBe(false);
        expect(rec?.targetPrice).toBeNull();
      });
    } finally {
      Object.defineProperty(globalThis, 'Notification', {
        configurable: true,
        value: OriginalNotification,
      });
    }
  });

  it('never fabricates reviews on ProductDetailModal and suppresses invalid NaN prices & negative discounts on DealSection', () => {
    const productWithoutReviews: Product = {
      ...PRODUCTS_DATA[0],
      price: Number.NaN,
      originalPrice: 500,
      reviews: [],
    };

    render(
      <MemoryRouter>
        <ProductDetailModal
          product={productWithoutReviews}
          onClose={() => {}}
          isWishlisted={false}
          onToggleWishlist={() => {}}
          onSelectAlternative={() => {}}
        />
      </MemoryRouter>
    );

    expect(
      screen.getByText(/No customer reviews are stored offline for this product/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/Delivered in 2 days/i)).not.toBeInTheDocument();
    expect(screen.getAllByText('Price unavailable').length).toBeGreaterThanOrEqual(1);

    const badDiscountDeal: Product = {
      ...PRODUCTS_DATA[0],
      price: 500,
      originalPrice: 400,
      dealExpiresAt: undefined,
    };

    render(
      <DealSection
        deals={[badDiscountDeal]}
        onViewProduct={() => {}}
        onToggleWishlist={() => {}}
        isWishlisted={() => false}
      />
    );

    expect(screen.queryByText(/VERIFIED LIVE DEALS/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/-25% OFF/i)).not.toBeInTheDocument();
  });
});

