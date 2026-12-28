import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ProductCard } from '../components/ProductCard';
import { App } from '../App';
import { convertWorkerSearchProduct, fetchLiveRetailerOffers } from '../lib/searchEngine';
import { getVerifiedLowestOffer } from '../lib/validation';

const checked = new Date().toISOString();
const title = 'Minimalist Niacinamide Serum 30 ml';
const quote = (retailer: string, price: number, mrp: number | null = null) => ({
  retailer, title, price, mrp, brand: 'Minimalist', variantDetected: '30 ml', updatedAt: checked,
  inStock: true, url: 'https://' + retailer + '.in/products/minimalist-serum', source: 'live' as const,
  verificationStatus: 'verified_live' as const, matchClassification: 'verified_match' as const, evidence: 'retailer_api',
});
const item = { id: 'audit', title, brand: 'Minimalist', category: 'skincare', quantity: '30 ml',
  imageUrl: 'https://img.example/serum.jpg', lowestPrice: null, mrp: null, discountPercent: 0, availableStores: [] };

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

it('filters the audit outliers from both search cards and older Worker compare responses', async () => {
  const rows = [quote('a', 159), quote('b', 450), quote('c', 569), quote('d', 599), quote('e', 22, 1299), quote('f', 60270)];
  const search = convertWorkerSearchProduct({ ...item, offers: rows });
  expect(search.storeOffers.map(o => o.price)).toEqual([450, 569, 599]);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ results: rows })));
  const result = await fetchLiveRetailerOffers({ query: title, product: search, forceRefresh: true });
  expect(result.offers.map(o => o.price)).toEqual([450, 569, 599]);
  expect(getVerifiedLowestOffer(result.offers)?.price).toBe(450);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ results: [] })));
  const cached = await fetchLiveRetailerOffers({ query: title, product: search, forceRefresh: true });
  expect(cached.offers[0].lastUpdated).toBe(checked);
  expect(getVerifiedLowestOffer(cached.offers)?.storeName).toBe('b');
});

it('shows a dated snapshot price, removes a search-link offer and leaves Best Price empty', () => {
  const snapshot = { ...quote('nykaa', 910), source: 'snapshot' as const, verificationStatus: 'snapshot' as const, evidence: 'snapshot' };
  const product = convertWorkerSearchProduct({ ...item, offers: [snapshot, { ...snapshot, price: 159, url: 'https://www.tirabeauty.com/search?q=serum' }] });
  render(<MemoryRouter><ProductCard product={product} saved={false} onSave={vi.fn()} /></MemoryRouter>);
  expect(screen.getByText(/Possible match · Last checked ·/)).toHaveTextContent(String(new Date(checked).getFullYear()));
  expect(screen.getByText(/₹910/)).toBeVisible();
  expect(screen.queryByText(/Best Price|₹159/)).toBeNull();
});

it.each(['/product/missing-beauty-slug', '/search?q=zzzzzzzz'])('keeps %s navigable with related products and retailer searches', async path => {
  history.replaceState(null, '', path);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ products: [], results: [] })));
  vi.stubGlobal('scrollTo', vi.fn());
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'No exact match found' })).toBeVisible();
  const searches = within(screen.getByRole('navigation', { name: 'Retailer searches' }));
  expect(searches.getByRole('link', { name: 'Search on Nykaa' })).toHaveAttribute('href', expect.stringContaining('/search/result/?q='));
  expect(document.querySelector('.pw-empty a[href^="/product/"]')).toBeNull();
});

it('links three distinct dated sellers and excludes a conflicting size', () => {
  const offers = ['one','two','three','four'].map((name, i) => ({
    ...quote(name, 420 + i, 500), variantDetected: i === 3 ? '50 ml' : '30 ml',
    verificationStatus: 'cached_live' as const, matchClassification: 'possible_match' as const,
    evidence: 'google_shopping',
  }));
  const product = convertWorkerSearchProduct({...item, offers});
  render(<MemoryRouter><ProductCard product={product} saved={false} onSave={vi.fn()} /></MemoryRouter>);
  expect(screen.getAllByRole('link').filter(link => link.getAttribute('target') === '_blank')).toHaveLength(3);
  expect(screen.queryByText(/Best Price|Fewer than 3|₹423/)).toBeNull();
  expect(screen.getAllByText(/Possible match · Last checked/).length).toBeGreaterThanOrEqual(3);
});
