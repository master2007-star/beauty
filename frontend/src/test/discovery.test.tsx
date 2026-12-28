import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ProductCard } from '../components/ProductCard';
import { PRODUCTS_DATA } from '../data/products';
import type { RetailerOffer } from '../types';
import { App } from '../App';
import rawSnapshot from './snapshot-2026-12-24.json';
// Shift fixture timestamps uniformly so relative ages (e.g. intentionally stale prod-10) stay identical.
const snapshotShiftMs = Date.now() - Date.parse(rawSnapshot.updatedAt);
const shiftIso = (value: unknown) => {
  if (typeof value !== 'string') return value;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed + snapshotShiftMs).toISOString() : value;
};
const snapshot = {
  ...rawSnapshot,
  updatedAt: shiftIso(rawSnapshot.updatedAt),
  products: Object.fromEntries(
    Object.entries(rawSnapshot.products).map(([id, entry]) => [
      id,
      {
        ...entry,
        offers: Array.isArray(entry.offers)
          ? entry.offers.map((offer) => {
              const row = offer as Record<string, unknown>;
              return {
                ...row,
                // This positive fixture supplies complete retailer titles for both dated rows.
                ...(['prod-10', 'prod-11'].includes(id) ? { matchedTitle: entry.productName } : {}),
                ...(row.lastCheckedAt ? { lastCheckedAt: shiftIso(row.lastCheckedAt) } : {}),
                ...(row.lastUpdated ? { lastUpdated: shiftIso(row.lastUpdated) } : {}),
              };
            })
          : entry.offers,
      },
    ]),
  ),
};

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

it('shows only verified image-approved products in home and local search', async () => {
  const entry = snapshot.products['prod-03'];
  const extra = [
    ['nykaa', 'https://www.nykaa.com/minimalist-niacinamide/p/123'],
    ['purplle', 'https://www.purplle.com/product/minimalist-niacinamide'],
  ].map(([storeId, url]) => ({ ...entry.offers[0], storeId, storeName: storeId, purchaseUrl: url, resolvedUrl: url }));
  const feed = { ...snapshot, products: { ...snapshot.products, 'prod-03': { ...entry, offers: [...entry.offers, ...extra] } } };
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(feed)));
  vi.stubGlobal('scrollTo', vi.fn());
  render(<App />);
  expect(await screen.findByRole('button', { name: /Save 10% Niacinamide/ }, { timeout: 5000 })).toBeVisible();
  // Least-preference: fewer-than-3-retailer products may appear only after qualifying ones.

  const heroSearch = await screen.findByRole('search');
  fireEvent.change(within(heroSearch).getByRole('textbox'), { target: { value: 'niacinamide' } });
  fireEvent.submit(heroSearch);
  expect(await screen.findByRole('heading', { name: 'niacinamide', level: 1 })).toBeInTheDocument();
  expect(location.search).toBe('?q=niacinamide');
  const cards = screen.getAllByRole('article');
  expect(cards.length).toBeGreaterThanOrEqual(1); expect(cards[0].textContent).toMatch(/Niacinamide/);
  const save = screen.getByRole('button', { name: /Save 10% Niacinamide/ });
  const card = within(save.closest('article')!);
  const productName = card.getByRole('heading').textContent!;
  fireEvent.click(save);
  expect(save).toHaveAttribute('aria-pressed', 'true');
  expect(card.queryByText(/Fewer than 3/)).toBeNull();
  fireEvent.click(card.getByRole('link', {name: /Niacinamide/}));
  expect(await screen.findByRole('heading', { name: productName, level: 1 })).toBeInTheDocument();
  expect(await screen.findByRole('heading', { name: 'compare store offers.' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Wishlist, 1 saved' })).toBeInTheDocument();
  expect(location.pathname).toMatch(/^\/product\//);
});

it('opens the catalogue from the navbar and exposes scanner, assistant and alerts in its menu', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ products: [], results: [] })));
  vi.stubGlobal('scrollTo', vi.fn());
  render(<App />);
  const nav = within(screen.getByRole('banner'));
  fireEvent.click(nav.getByRole('button', { name: 'Open menu' }));
  const menu = within(nav.getByRole('navigation', { name: 'More navigation' }));
  for (const name of ['scan a barcode', 'beauty assistant', 'price alerts']) {
    expect(menu.getByRole('button', { name })).toBeInTheDocument();
  }
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(nav.getByRole('button', { name: 'Open menu' })).toHaveFocus();
  fireEvent.click(nav.getByRole('button', { name: 'Search products' }));
  expect(await screen.findByRole('textbox', { name: 'Search all beauty' })).toBeInTheDocument();
  expect(location.pathname).toBe('/search');
});

it('does not surface unverified universal-search discoveries', async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('live-prices.json')) return Response.json(snapshot);
    return Response.json({ products: [{ id: 'new-unverified', title: 'Unverified Sunscreen', brand: 'Unknown', category: 'skincare', imageUrl: '/images/products/prod-01.webp', lowestPrice: 0, mrp: null, availableStores: [], offers: [] }], results: [] });
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('scrollTo', vi.fn());
  history.replaceState(null, '', '/search?q=unverified%20sunscreen');
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'unverified sunscreen', level: 1 })).toBeInTheDocument();
  expect(screen.queryByText('Unverified Sunscreen')).not.toBeInTheDocument();
  expect(await screen.findByText(/fewer than 3 retailers/)).toBeVisible();
});

it('does not classify verified toner as a sunscreen search result', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) =>
    String(input).includes('live-prices.json') ? Response.json(snapshot) : Response.json({ products: [], results: [] })));
  vi.stubGlobal('scrollTo', vi.fn());
  history.replaceState(null, '', '/search?q=sunscreen');
  render(<App />);
  expect(await screen.findByText(/fewer than 3 retailers/)).toBeInTheDocument();
  expect(screen.queryByText('Green Tea Alcohol-Free Toner with Glycolic Acid')).not.toBeInTheDocument();
});

it('keeps the rebuilt homepage feature destinations reachable from its tools and navigation', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ products: [], results: [] })));
  vi.stubGlobal('scrollTo', vi.fn());
  render(<App />);

  const tools = await screen.findByRole('heading', { name: 'Tools for your routine' });
  const home = within(tools.closest('.home-tools') as HTMLElement);
  for (const [name, destination] of [
    ['Ingredient checker', '/ingredients'],
    ['Build a routine', '/routines'],
    ['Offers & coupons', '/offers'],
    ['Compare products', '/compare'],
  ]) {
    expect(home.getByRole('link', { name: new RegExp(name, 'i') })).toHaveAttribute('href', destination);
  }

  const nav = within(screen.getByRole('banner'));
  expect(nav.getByRole('button', { name: 'Search products' })).toBeInTheDocument();
  expect(nav.getByRole('button', { name: 'Scan a barcode' })).toBeInTheDocument();
  fireEvent.click(nav.getByRole('button', { name: 'Open menu' }));
  const menu = within(nav.getByRole('navigation', { name: 'More navigation' }));
  expect(menu.getByRole('button', { name: /price alerts/i })).toBeInTheDocument();
  expect(menu.getByRole('link', { name: 'watchlist' })).toHaveAttribute('href', '/watchlist');
});

it('labels only a verified exact-variant offer as Best Price on a product card', () => {
  const product = PRODUCTS_DATA.find(p => p.id === 'prod-03')!;
  const offer: RetailerOffer = {
    storeId: 'nykaa', storeName: 'Nykaa', price: 499, originalPrice: 599,
    inStock: true, deliveryDays: 'Check retailer', shippingFee: null,
    purchaseUrl: 'https://www.nykaa.com/minimalist-niacinamide-serum/p/12345',
    verificationStatus: 'verified_live', sourceType: 'verified_live', evidence: 'retailer_api',
    matchClassification: 'verified_match', lastUpdated: new Date().toISOString(),
  };
  function shelf(observation: RetailerOffer) {
    const item = { ...product, storeOffers: [observation] };
    return <MemoryRouter><ProductCard product={item} saved={false} onSave={vi.fn()} /></MemoryRouter>;
  }
  const { rerender } = render(shelf(offer));
  expect(screen.getByText('Best Price')).toBeVisible();
  expect(screen.getByText('₹499')).toBeVisible();
  expect(screen.getByText(/−17%/)).toBeInTheDocument();
  rerender(shelf({ ...offer, originalPrice: undefined }));
  expect(screen.queryByText(/−17%/)).not.toBeInTheDocument();
  rerender(shelf({ ...offer, matchClassification: 'possible_match' }));
  expect(screen.queryByText(/₹499|Best Price|−17%/)).not.toBeInTheDocument();
  expect(screen.getByText('Price unavailable')).toBeVisible();
  rerender(shelf({ ...offer, variant: '30 ml', sourceType: 'cached', verificationStatus: 'imported_historical',
    lastUpdated: new Date(Date.now() - 4 * 86400000).toISOString() }));
  expect(screen.getByText(/Last checked/)).toBeVisible();
  expect(screen.getByText('₹499')).toBeVisible();
  expect(screen.queryByText('Best Price')).toBeNull();
});
