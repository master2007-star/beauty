import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { isPublicCatalogueProduct } from '../lib/publicCatalogue';
import { convertWorkerSearchProduct, fetchLiveRetailerOffers, type WorkerSearchProduct } from '../lib/searchEngine';
import { searchProductsLocal } from '../lib/matching';
import { LiveRetailerPriceComparison } from '../components/LiveRetailerPriceComparison';
import { PriceProvider } from '../context/PriceContext';
import { PRODUCTS_DATA } from '../data/products';

const freshIso = () => new Date().toISOString();

function makeVerifiedWorkerProduct(overrides: Partial<WorkerSearchProduct> = {}): WorkerSearchProduct {
  const updatedAt = freshIso();
  const item: WorkerSearchProduct = {
    id: 'shopify-plum-niacinamide-30ml',
    title: 'Plum 10% Niacinamide Face Serum',
    brand: 'Plum',
    category: 'skincare',
    quantity: '30 ml',
    imageUrl: 'https://cdn.shopify.com/s/files/1/0390/2985/files/plum-nia.webp',
    lowestPrice: 520,
    mrp: 649,
    discountPercent: 20,
    availableStores: ['Plum Official Store'],
    productUrl: 'https://plumgoodness.com/products/plum-niacinamide-10?variant=707',
    source: 'live',
    offers: [{
      retailer: 'Plum Official Store',
      title: 'Plum 10% Niacinamide Face Serum',
      price: 520,
      mrp: 649,
      inStock: true,
      url: 'https://plumgoodness.com/products/plum-niacinamide-10?variant=707',
      source: 'live',
      evidence: 'retailer_api',
      matchClassification: 'verified_match',
      verificationStatus: 'verified_live',
      variantDetected: '30 ml',
      updatedAt,
    }],
    ...overrides,
  };
  if (overrides.offers) return item;
  const first = item.offers![0];
  item.offers!.push(
    { ...first, retailer: 'Nykaa', url: 'https://www.nykaa.com/plum-niacinamide/p/123' },
    { ...first, retailer: 'Purplle', url: 'https://www.purplle.com/product/plum-niacinamide' },
  );
  return item;
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

describe('global dynamic discovery public eligibility', () => {
  it('accepts verified dynamically discovered Shopify products with exact variant, MRP, stock, direct URL, and real HTTPS image', () => {
    const product = convertWorkerSearchProduct(makeVerifiedWorkerProduct());
    expect(product.storeOffers[0].variant).toBe('30 ml');
    expect(product.storeOffers[0].originalPrice).toBe(649);
    expect(isPublicCatalogueProduct(product)).toBe(true);
  });

  it('accepts honest full-MRP offers where MRP equals selling price', () => {
    const base = makeVerifiedWorkerProduct();
    const product = convertWorkerSearchProduct({
      ...base,
      lowestPrice: 649,
      mrp: 649,
      discountPercent: 0,
      offers: base.offers!.map(o => ({ ...o, price: 649, mrp: 649 })),
    });
    expect(isPublicCatalogueProduct(product)).toBe(true);
    expect(product.originalPrice).toBe(649);
  });

  it('rejects dynamically discovered products missing image, using placeholder image, missing MRP, OOS, or stale', () => {
    const base = makeVerifiedWorkerProduct();

    // Missing image
    expect(isPublicCatalogueProduct(convertWorkerSearchProduct({ ...base, imageUrl: null }))).toBe(false);
    // Placeholder / stock photo
    expect(isPublicCatalogueProduct(convertWorkerSearchProduct({ ...base, imageUrl: 'https://images.unsplash.com/photo-123' }))).toBe(false);
    // Spoofed local asset path on dynamic ID
    expect(isPublicCatalogueProduct(convertWorkerSearchProduct({ ...base, imageUrl: '/images/products/prod-03.webp' }))).toBe(false);
    // Missing MRP
    expect(isPublicCatalogueProduct(convertWorkerSearchProduct({
      ...base,
      mrp: null,
      offers: base.offers!.map(o => ({ ...o, mrp: null })),
    }))).toBe(false);
    // Out of stock
    expect(isPublicCatalogueProduct(convertWorkerSearchProduct({
      ...base,
      offers: base.offers!.map(o => ({ ...o, inStock: false })),
    }))).toBe(false);
    // Stale (>24h)
    expect(isPublicCatalogueProduct(convertWorkerSearchProduct({
      ...base,
      offers: base.offers!.map(o => ({ ...o, updatedAt: '2020-01-01T00:00:00.000Z' })),
    }))).toBe(false);
    // Search URL instead of direct PDP
    expect(isPublicCatalogueProduct(convertWorkerSearchProduct({
      ...base,
      offers: [{ ...base.offers![0], url: 'https://plumgoodness.com/search?q=niacinamide' }],
    }))).toBe(false);
  });

  it('handles spelling mistakes in local product search', () => {
    const hits = searchProductsLocal(PRODUCTS_DATA, 'minmalist niaciamide');
    expect(hits.some((p) => p.brand === 'Minimalist' && /niacinamide/i.test(p.name))).toBe(true);
  });

  it('keeps fresh verified live offers visible from cache and displays honest full-MRP rows', async () => {
    const updatedAt = freshIso();
    const product = convertWorkerSearchProduct(makeVerifiedWorkerProduct({
      lowestPrice: 649,
      mrp: 649,
      discountPercent: 0,
      offers: [{
        retailer: 'Plum Official Store',
        title: 'Plum 10% Niacinamide Face Serum',
        price: 649,
        mrp: 649,
        inStock: true,
        url: 'https://plumgoodness.com/products/plum-niacinamide-10?variant=707',
        source: 'live',
        evidence: 'retailer_api',
        matchClassification: 'verified_match',
        verificationStatus: 'verified_live',
        variantDetected: '30 ml',
        updatedAt,
      }],
    }));

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes('/api/compare')) {
        return Response.json({
          updatedAt,
          results: [{
            retailer: 'Plum Official Store',
            title: 'Plum 10% Niacinamide Face Serum',
            price: 649,
            mrp: 649,
            inStock: true,
            url: 'https://plumgoodness.com/products/plum-niacinamide-10?variant=707',
            source: 'live',
            evidence: 'retailer_api',
            matchClassification: 'verified_match',
            verificationStatus: 'verified_live',
            variantDetected: '30 ml',
            brand: 'Plum',
            updatedAt,
          }],
          retailerStatuses: [{ retailer: 'Plum Official Store', domain: 'plumgoodness.com', status: 'retrieved' }],
        });
      }
      return Response.json({ products: {} });
    }));

    // Warm the 5-minute compare cache
    const first = await fetchLiveRetailerOffers({
      query: 'Plum 10% Niacinamide Face Serum',
      product,
      productId: product.id,
      targetVariant: '30 ml',
    });
    expect(first.offers.length).toBe(1);

    render(
      <MemoryRouter>
        <PriceProvider>
          <LiveRetailerPriceComparison
            product={product}
            productId={product.id}
            slug={product.slug!}
            productName={product.name}
            brand={product.brand}
            targetVariant={product.quantity}
            fallbackOffers={product.storeOffers}
          />
        </PriceProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Best Price')).toBeVisible();
    expect(screen.getByText(/MRP ₹649/)).toBeVisible();
    expect(screen.queryByText(/−0%/)).not.toBeInTheDocument();
  });
});
