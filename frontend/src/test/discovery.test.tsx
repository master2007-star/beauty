import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ProductCard } from '../components/ProductCard';
import { PRODUCTS_DATA } from '../data/products';
import type { RetailerOffer } from '../types';
import { App } from '../App';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

it('opens an exact catalogue product from hero search and keeps its saved state across routes', async () => {
  // An empty Worker response exercises the catalogue path without depending on a retailer.
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ products: [], results: [] })));
  vi.stubGlobal('scrollTo', vi.fn());
  render(<App />);
  const heroSearch = await screen.findByRole('search');
  fireEvent.change(within(heroSearch).getByRole('textbox'), { target: { value: 'sunscreen' } });
  fireEvent.submit(heroSearch);
  expect(await screen.findByRole('heading', { name: 'sunscreen', level: 1 })).toBeInTheDocument();
  expect(location.search).toBe('?q=sunscreen');
  const cards = screen.getAllByRole('article');
  expect(cards.length).toBeGreaterThanOrEqual(8);
  const save = screen.getByRole('button', { name: /Save Watermelon Cooling Sunscreen/ });
  const card = within(save.closest('article')!);
  const productName = card.getByRole('heading').textContent!;
  const referencePrice = card.getByText(/^₹/).textContent!;
  fireEvent.click(save);
  expect(save).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(card.getByRole('link'));
  expect(await screen.findByRole('heading', { name: productName, level: 1 })).toBeInTheDocument();
  expect(within(document.querySelector('.product-reference-price') as HTMLElement).getByText(referencePrice)).toBeVisible();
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
  expect(screen.getByText('Catalogue baseline')).toBeInTheDocument();
  expect(screen.getByText('₹569')).toBeInTheDocument();
});
