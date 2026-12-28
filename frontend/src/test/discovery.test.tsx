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
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(snapshot)));
  vi.stubGlobal('scrollTo', vi.fn());
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'The shelf edit', level: 2 }, { timeout: 5000 })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save 10% Niacinamide Face Serum with Zinc PCA' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save Clear Face Cleansing Foam with pH 5.5' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Save Green Tea Alcohol-Free Toner with Glycolic Acid' }).length).toBeGreaterThan(0);
  expect(screen.getByRole('button', { name: 'Save Maleic Bond Repair Complex 5% Hair Serum' })).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Save Ultra UV Hydrating Sunscreen' }).length).toBeGreaterThan(0);
  expect(screen.queryByText(/catalogue fallback offers/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/Catalogue retailer comparison; not live-verified/i)).not.toBeInTheDocument();
  // 16 on the shelf (stale-but-verified prod-10 included), 15 with a
  // fresh verified best price.
  expect(screen.getAllByText('16', { selector: '.catalogue-stats strong' })).toHaveLength(1);
  expect(screen.getAllByText('15', { selector: '.catalogue-stats strong' })).toHaveLength(1);
  expect(screen.getByRole('heading', { name: 'Sunscreen, compared' })).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Save Oxybenzone & OMC Free Sunscreen' }).length).toBeGreaterThan(0);
  expect(screen.queryByText(/Studio Fix Fluid/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Watermelon Cooling Sunscreen/)).not.toBeInTheDocument();

  const heroSearch = await screen.findByRole('search');
  fireEvent.change(within(heroSearch).getByRole('textbox'), { target: { value: 'niacinamide' } });
  fireEvent.submit(heroSearch);
  expect(await screen.findByRole('heading', { name: 'niacinamide', level: 1 })).toBeInTheDocument();
  expect(location.search).toBe('?q=niacinamide');
  const cards = screen.getAllByRole('article');
  expect(cards).toHaveLength(1);
  const save = screen.getByRole('button', { name: /Save 10% Niacinamide/ });
  const card = within(save.closest('article')!);
  const productName = card.getByRole('heading').textContent!;
  fireEvent.click(save);
  expect(save).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(card.getByRole('link'));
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
  const verifiedCards = screen.getAllByRole('article');
  expect(verifiedCards.length).toBeGreaterThan(0);
  for (const card of verifiedCards) {
    expect(card.textContent).toContain("Re'equil Official Store");
    expect(card.textContent).toContain('Best Price');
  }
});

it('does not classify verified toner as a sunscreen search result', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) =>
    String(input).includes('live-prices.json') ? Response.json(snapshot) : Response.json({ products: [], results: [] })));
  vi.stubGlobal('scrollTo', vi.fn());
  history.replaceState(null, '', '/search?q=sunscreen');
  render(<App />);
  expect(await screen.findByText('4 products · 1 brands')).toBeInTheDocument();
  expect(screen.queryByText('Green Tea Alcohol-Free Toner with Glycolic Acid')).not.toBeInTheDocument();
  expect(screen.getAllByRole('article')).toHaveLength(4);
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
