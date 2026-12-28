import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { isEligiblePublicProduct, rankSearchProducts } from '../src/index.ts';
import { correctBeautyTypos, isMultipackOrBundleText, isValidProductImageUrl } from '../src/feedQuality.ts';
import {
  parseScrapingAntJsonPayload,
  searchOfficialShopifyStores,
  selectExactShopifyVariant,
  selectTargetShopifyStores,
  SHOPIFY_D2C_STORES,
} from '../src/shopifyStores.ts';

const freshIso = () => new Date().toISOString();

test('correctBeautyTypos fixes common Indian beauty brand and category misspellings', () => {
  assert.equal(correctBeautyTypos('minmalist niaciamide serm'), 'minimalist niacinamide serum');
  assert.equal(correctBeautyTypos('dot n key sunscren'), 'dot & key sunscreen');
  assert.equal(correctBeautyTypos('reequil moisturizer'), "re'equil moisturiser");
  assert.equal(correctBeautyTypos('bellavita perfum'), 'bella vita perfume');
  assert.equal(correctBeautyTypos('plum goodnes shampo'), 'plum shampoo');
  assert.equal(correctBeautyTypos('foxtal lipstik'), 'foxtale lipstick');
});

test('isValidProductImageUrl rejects placeholders, stock sites, and data URLs', () => {
  assert.equal(isValidProductImageUrl('https://cdn.shopify.com/s/files/1/0306/6262/3364/files/50g.webp'), true);
  assert.equal(isValidProductImageUrl('/images/products/prod-32.webp'), true);
  assert.equal(isValidProductImageUrl(''), false);
  assert.equal(isValidProductImageUrl('https://images.unsplash.com/photo-123'), false);
  assert.equal(isValidProductImageUrl('https://example.com/placeholder.png'), false);
  assert.equal(isValidProductImageUrl('data:image/png;base64,abc'), false);
});

test('isMultipackOrBundleText catches combos, duos, packs, and bundles', () => {
  assert.equal(isMultipackOrBundleText('Sunscreen SPF 50 50g Pack of 2'), true);
  assert.equal(isMultipackOrBundleText('Vitamin C Combo Duo'), true);
  assert.equal(isMultipackOrBundleText('50 ml + 30 ml Kit'), true);
  assert.equal(isMultipackOrBundleText('Ultra Matte Dry Touch Sunscreen 50 g'), false);
});

test('selectTargetShopifyStores routes brand queries directly and category queries across many D2C brands', () => {
  const minimalist = selectTargetShopifyStores('minmalist niacinamide', 'skincare', 6);
  assert.deepEqual(minimalist.map((s) => s.id), ['minimalist']);

  const sunscreens = selectTargetShopifyStores('sunscreen', 'skincare', 6);
  assert.equal(sunscreens.length, 6);
  assert.ok(new Set(sunscreens.map((s) => s.brand)).size >= 6);

  const perfumes = selectTargetShopifyStores('perfume', 'fragrance', 6);
  assert.ok(perfumes.some((s) => s.id === 'bellavita'));
});

test('selectExactShopifyVariant binds price, MRP, stock, image, and URL to one exact variant and rejects combos/minis/missing MRP', () => {
  const store = SHOPIFY_D2C_STORES.find((s) => s.id === 'minimalist');
  const product = {
    title: 'SPF 50 Sunscreen',
    handle: 'multi-vitamin-spf-50',
    image: { src: 'https://cdn.shopify.com/default.jpg' },
    images: [
      { id: 10, src: 'https://cdn.shopify.com/50g.jpg', variant_ids: [222] },
    ],
    variants: [
      { id: 111, title: 'Mini 10 g', price: '199.00', compare_at_price: '249.00', available: true },
      { id: 222, title: '50 g', price: '379.00', compare_at_price: '399.00', available: true, image_id: 10 },
      { id: 333, title: 'Pack of 2 - 50 g', price: '699.00', compare_at_price: '798.00', available: true },
    ],
  };

  const selected = selectExactShopifyVariant(product, store, { category: 'skincare' });
  assert.ok(selected);
  assert.equal(selected.quantity, '50 g');
  assert.equal(selected.price, 379);
  assert.equal(selected.mrp, 399);
  assert.equal(selected.inStock, true);
  assert.equal(selected.imageUrl, 'https://cdn.shopify.com/50g.jpg');
  assert.equal(selected.url, 'https://beminimalist.co/products/multi-vitamin-spf-50?variant=222');

  // Missing compare_at_price must be rejected (no fabricated MRP).
  const noMrp = selectExactShopifyVariant({
    ...product,
    variants: [{ id: 444, title: '50 g', price: '379.00', compare_at_price: null, available: true }],
  }, store);
  assert.equal(noMrp, null);

  // Full MRP (compare_at_price === price) is honest and allowed with 0% discount.
  const fullMrp = selectExactShopifyVariant({
    ...product,
    variants: [{ id: 555, image_id: 10, title: '50 g', price: '399.00', compare_at_price: '399.00', available: true }],
  }, store);
  assert.ok(fullMrp);
  assert.equal(fullMrp.price, 399);
  assert.equal(fullMrp.mrp, 399);
  assert.equal(fullMrp.discountPercent, 0);

  // Wrong requested size returns null.
  assert.equal(selectExactShopifyVariant(product, store, { requestedSize: '100 g' }), null);
});

test('parseScrapingAntJsonPayload unwraps JSON and HTML <pre> wrapped JSON responses', () => {
  assert.deepEqual(
    parseScrapingAntJsonPayload('{"product":{"title":"Test"}}', 'application/json'),
    { product: { title: 'Test' } }
  );
  assert.deepEqual(
    parseScrapingAntJsonPayload('<html><body><pre>{&quot;product&quot;:{&quot;title&quot;:&quot;Wrapped&quot;}}</pre></body></html>', 'text/html'),
    { product: { title: 'Wrapped' } }
  );
});

test('searchOfficialShopifyStores routes exclusively through ScrapingAnt API', async () => {
  const original = globalThis.fetch;
  const calledUrls = [];
  globalThis.fetch = async (input) => {
    const u = String(input);
    calledUrls.push(u);
    assert.ok(u.startsWith('https://api.scrapingant.com/v2/general?'), `Expected ScrapingAnt URL, got ${u}`);
    if (u.includes('suggest.json')) {
      return Response.json({
        resources: { results: { products: [{ title: '10% Niacinamide Face Serum', url: '/products/niacinamide-10' }] } },
      });
    }
    if (u.includes('niacinamide-10.json')) {
      return Response.json({
        product: {
          title: '10% Niacinamide Face Serum',
          handle: 'niacinamide-10',
          image: { src: 'https://cdn.shopify.com/nia10.webp' },
          variants: [{ id: 901, title: '30 ml', price: '569.00', compare_at_price: '599.00', available: true }],
        },
      });
    }
    return new Response('', { status: 404 });
  };

  try {
    const hits = await searchOfficialShopifyStores('minmalist niacinamide', 'skincare', 'test-sa-key');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].brand, 'Minimalist');
    assert.equal(hits[0].quantity, '30 ml');
    assert.equal(hits[0].price, 569);
    assert.equal(hits[0].mrp, 599);
    assert.equal(hits[0].imageUrl, 'https://cdn.shopify.com/nia10.webp');
    assert.ok(calledUrls.length >= 2);
  } finally {
    globalThis.fetch = original;
  }
});

test('/api/search auto-persists verified Shopify products into /api/catalogue and /health reports readiness without leaking keys', async () => {
  const original = globalThis.fetch;
  const kvStore = new Map();
  const env = {
    SCRAPINGANT_KEY: 'secret-sa-should-not-leak',
    SERPAPI_KEY: 'secret-serp-should-not-leak',
    CATALOGUE_KV: {
      async get(k) { return kvStore.get(k) ?? null; },
      async put(k, v) { kvStore.set(k, v); },
    },
  };
  globalThis.fetch = async (input) => {
    const u = String(input);
    if (u.includes('raw.githubusercontent.com')) return Response.json({ products: {} });
    if (u.includes('api.scrapingant.com')) {
      if (u.includes('suggest.json')) {
        return Response.json({
          resources: { results: { products: [{ title: 'Plum 10% Niacinamide Serum', url: '/products/plum-niacinamide-10' }] } },
        });
      }
      if (u.includes('plum-niacinamide-10.json')) {
        return Response.json({
          product: {
            title: 'Plum 10% Niacinamide Serum',
            handle: 'plum-niacinamide-10',
            image: { src: 'https://cdn.shopify.com/plum-nia.webp' },
            variants: [{ id: 707, title: '30 ml', price: '520.00', compare_at_price: '649.00', available: true }],
          },
        });
      }
    }
    return new Response('', { status: 404 });
  };

  try {
    const healthResp = await worker.fetch(new Request('https://worker.example/health'), env);
    const healthText = await healthResp.text();
    assert.ok(!healthText.includes('secret-sa-should-not-leak'));
    assert.ok(!healthText.includes('secret-serp-should-not-leak'));
    const health = JSON.parse(healthText);
    assert.equal(health.serpapiConfigured, true);
    assert.equal(health.scrapingantConfigured, true);
    assert.equal(health.cataloguePersistence, 'kv');

    const searchResp = await worker.fetch(new Request('https://worker.example/api/search?q=plum%20niaciamide%20serum'), env);
    const search = await searchResp.json();
    assert.equal(search.products[0].brand, 'Plum');
    assert.equal(search.products[0].lowestPrice, 520);
    assert.equal(search.products[0].mrp, 649);
    assert.equal(search.products[0].priceStatus, 'verified_live');
    assert.equal(search.products[0].imageUrl, 'https://cdn.shopify.com/plum-nia.webp');

    const catResp = await worker.fetch(new Request('https://worker.example/api/catalogue'), env);
    const cat = await catResp.json();
    assert.equal(cat.total, 1);
    assert.equal(cat.products[0].brand, 'Plum');
    assert.equal(isEligiblePublicProduct(cat.products[0]), true);

    // Out-of-stock or stale products are excluded from public catalogue eligibility.
    assert.equal(isEligiblePublicProduct({
      ...cat.products[0],
      offers: [{ ...cat.products[0].offers[0], inStock: false }],
    }), false);
    assert.equal(isEligiblePublicProduct({
      ...cat.products[0],
      offers: [{ ...cat.products[0].offers[0], updatedAt: '2020-01-01T00:00:00.000Z' }],
    }), false);

    // Exact brand + product name search ranks that exact product first.
    const ranked = rankSearchProducts([
      {
        id: 'other', brand: 'Plum', title: 'Plum 5% Niacinamide Serum', category: 'skincare',
        imageUrl: 'https://cdn.shopify.com/5.webp', lowestPrice: 400, mrp: 500, discountPercent: 20,
        availableStores: ['Plum Official Store'], productUrl: 'https://plumgoodness.com/products/plum-5',
        source: 'live', quantity: '30 ml',
        offers: [{ retailer: 'Plum Official Store', title: 'Plum 5% Niacinamide Serum', price: 400, mrp: 500, inStock: true, url: 'https://plumgoodness.com/products/plum-5', source: 'live', evidence: 'retailer_api', matchClassification: 'verified_match', verificationStatus: 'verified_live', variantDetected: '30 ml', updatedAt: freshIso() }],
      },
      cat.products[0],
    ], 'Plum 10% Niacinamide Serum');
    assert.equal(ranked[0].title, 'Plum 10% Niacinamide Serum');
  } finally {
    globalThis.fetch = original;
  }
});
