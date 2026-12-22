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
import { useCatalogue } from '../../hooks/useCatalogue';
import { DISCOVERY_PRODUCTS } from '../../data/discoveryProducts';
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

function SnapshotOfferHarness({ productId = 'prod-01' }: { productId?: string }) {
  const { products } = useCatalogue();
  const offer = products.find(product => product.id === productId)?.storeOffers
    .find(item => item.storeId === 'google_shopping');
  return <output data-testid="snapshot-offer">{offer ? `${offer.price}|${offer.originalPrice}|${offer.stockStatus}|${offer.purchaseUrl}|${offer.sourceType}|${offer.verificationStatus}|${offer.matchClassification}|${offer.evidence}` : 'missing'}</output>;
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Audit Regression Suite — Reactivity, Scanner Errors, Alerts & Honest UI', () => {
  it('imports a google_shopping snapshot offer into product-page catalogue data', async () => {
    const product = PRODUCTS_DATA.find(p => p.id === 'prod-01')!;
    const directUrl = 'https://www.looknstyle.in/products/dot-key-watermelon-cooling-sunscreen-spf-50-pa-with-hyaluronic-acid-50g';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        updatedAt: new Date().toISOString(),
        products: { 'prod-01': { productId: 'prod-01', brand: product.brand, productName: product.name, offers: [{
          storeId: 'google_shopping', storeName: 'Looknstyle', price: 369, originalPrice: 1080,
          inStock: true, sourceType: 'live', status: 'success', matchedTitle: `${product.brand} ${product.name} 50 g`,
          matchedVariant: `${product.brand} ${product.name} 50 g`, purchaseUrl: directUrl, resolvedUrl: directUrl,
        }] } },
      }),
    } as Response);
    render(<AppTestProviders><SnapshotOfferHarness /></AppTestProviders>);
    await waitFor(() => expect(screen.getByTestId('snapshot-offer')).toHaveTextContent(`369|1080|In Stock|${directUrl}`));
  });

  it.each([
    ['prod-10', 'Sebamed Clear Face Cleansing Foam 150 ml', 'Sebamed Clear Face Cleansing Foam 150 ml', 'https://biddano.com/marketplace/product/37f9c0b4-ddc6-4cad-915d-466dd7d41209', 625.89, 799],
    ['prod-14', 'MAC Studio Fix Fluid SPF 15 24HR Matte Foundation NW22 30 ml', 'NW22 30 ml', 'https://zoracosmetic.com/product/mac-studio-fix-fluid-spf-15-24hr-matte-foundation-plus-oil-control-30ml/', 3240, 3600],
  ])('imports fresh %s offer as verified product data', async (productId, title, variant, url, price, mrp) => {
    const product = PRODUCTS_DATA.find(p => p.id === productId)!;
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      updatedAt: new Date().toISOString(),
      products: { [productId]: { productId, brand: product.brand, productName: product.name, offers: [{
        storeId: 'google_shopping', storeName: productId === 'prod-10' ? 'Biddano' : 'Zora',
        price, originalPrice: mrp, inStock: true, sourceType: 'live', status: 'success',
        matchedTitle: title, matchedVariant: variant, purchaseUrl: url, resolvedUrl: url,
        lastChecked: '23 Dec 2026, 12:24 AM IST', lastCheckedAt: new Date().toISOString(),
      }] } },
    }) as Response);
    window.history.replaceState({}, '', `/?product=${productId}`);
    render(<AppTestProviders><SnapshotOfferHarness productId={productId} /></AppTestProviders>);
    await waitFor(() => expect(screen.getByTestId('snapshot-offer')).toHaveTextContent(
      `${price}|${mrp}|In Stock|${url}|verified_live|verified_live|verified_match|product_page`,
    ));
  });

  it('keeps cached snapshot offers historical', async () => {
    const product = PRODUCTS_DATA.find(p => p.id === 'prod-10')!;
    const url = 'https://biddano.com/marketplace/product/37f9c0b4-ddc6-4cad-915d-466dd7d41209';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      updatedAt: new Date().toISOString(),
      products: { 'prod-10': { productId: 'prod-10', brand: product.brand, productName: product.name, offers: [{
        storeId: 'google_shopping', storeName: 'Biddano', price: 625.89, originalPrice: 799, inStock: true,
        sourceType: 'cached', status: 'success', matchedTitle: 'Sebamed Clear Face Cleansing Foam 150 ml',
        matchedVariant: '150 ml', purchaseUrl: url, resolvedUrl: url, lastCheckedAt: new Date().toISOString(),
      }] } },
    }) as Response);
    window.history.replaceState({}, '', '/?product=prod-10');
    render(<AppTestProviders><SnapshotOfferHarness productId="prod-10" /></AppTestProviders>);
    await waitFor(() => expect(screen.getByTestId('snapshot-offer')).toHaveTextContent(
      `${url}|cached|imported_historical|possible_match|undefined`,
    ));
  });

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

  it('keeps a fresh search Buy link when compare only returns weaker Tira metadata', async () => {
    const product = DISCOVERY_PRODUCTS[0];
    const url = 'https://www.tirabeauty.com/product/minimalist-multi-vitamin-spf-50-pa--sunscreen---50g-hc5surz7nn5g';
    const checked = new Date(Date.now() - 1000).toISOString();
    const quote = {retailer:'Tira Beauty',title:`Minimalist ${product.name} 50 g`,brand:'Minimalist',price:339,mrp:399,inStock:true,url,source:'live',evidence:'product_page',verificationStatus:'verified_live',matchClassification:'verified_match',variantDetected:'50 g',updatedAt:new Date().toISOString()};
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => String(input).includes('/api/compare')
      ? Response.json({results:[quote]}) : Response.json({}));
    render(<AppTestProviders><LiveRetailerPriceComparison product={product} productId={product.id}
      slug={product.id} productName={product.name} brand={product.brand} targetVariant={product.quantity}
      fallbackOffers={[{storeId:'tira',storeName:'Tira Beauty',price:359,originalPrice:399,inStock:true,shippingFee:null,deliveryDays:'Check retailer',purchaseUrl:url,evidence:'retailer_api',sourceType:'verified_live',verificationStatus:'verified_live',matchClassification:'verified_match',lastUpdated:checked}]}
    /></AppTestProviders>);
    await screen.findByText('Retrieved 1 Indian retailer offers.');
    expect(screen.getByRole('link', { name:'Buy' })).toHaveAttribute('href', url);
    expect(screen.getAllByText('₹359')).toHaveLength(2);
    expect(screen.queryByText('₹339')).not.toBeInTheDocument();

    fetchMock.mockImplementation(async (input) => String(input).includes('/api/compare')
      ? Response.json({results:[{...quote, evidence:'retailer_api', inStock:false}]}) : Response.json({}));
    fireEvent.click(screen.getByRole('button', { name:'Refresh Live Prices' }));
    await screen.findByText('Out of Stock');
    expect(screen.queryByRole('link', { name:'Buy' })).not.toBeInTheDocument();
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

    fireEvent.click(await screen.findByRole('button', { name: /Import Local Snapshot/i }));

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

      const input = screen.getByPlaceholderText('Enter barcode digits');
      fireEvent.change(input, { target: { value: '123' } });
      fireEvent.submit(input.closest('form')!);

      expect(
        screen.getByText(/correct check digit/i)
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
    expect(screen.getAllByText('Price check pending').length).toBeGreaterThanOrEqual(1);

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

