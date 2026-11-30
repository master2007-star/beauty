import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.ts';
import {
  parsePrice, availabilityFromFlags, availabilityFromText, robotsAllowsPath,
  normalizeCompareResults, rankSearchProducts, discoverUniversalProducts,
} from '../src/index.ts';
import {
  identifyRetailer, isIndianMarketListing, isProductListingUrl,
  inferIndianProductCategory, extractHardwareSpecifications, incompatibleHardware,
} from '../src/retailers.ts';

test('robots parser applies longest-match allow rules and wildcard patterns', () => {
  const policy = `User-agent: *\nDisallow: /private/\nAllow: /private/product/\nDisallow: /*.pdf$\n`;
  assert.equal(robotsAllowsPath(policy, '/private/account'), false);
  assert.equal(robotsAllowsPath(policy, '/private/product/item-1'), true);
  assert.equal(robotsAllowsPath(policy, '/catalog/item-1'), true);
  assert.equal(robotsAllowsPath(policy, '/docs/price-list.pdf'), false);
});

test('parses INR and availability evidence conservatively', () => {
  assert.equal(parsePrice('₹1,49,900'), 149900);
  assert.equal(parsePrice('Rs. 1.2k'), 1200);
  assert.equal(parsePrice('0'), null);
  assert.equal(parsePrice('not a price'), null);
  assert.equal(availabilityFromFlags(undefined, undefined), 'unknown');
  assert.equal(availabilityFromFlags(false, true), 'out_of_stock');
  assert.equal(availabilityFromFlags(true), 'in_stock');
  assert.equal(availabilityFromText('₹499 · product details'), 'unknown');
  assert.equal(availabilityFromText('In stock today · ₹499'), 'in_stock');
});

test('prefers live retailer results and excludes stale snapshots from the best-price total', () => {
  const result = normalizeCompareResults([
    { retailer: 'Nykaa', title: 'Phone', imageUrl: null, price: 99000, mrp: 110000, discountPercent: 0, inStock: true, availabilityStatus: 'in_stock', url: 'https://nykaa.com/p/1', source: 'snapshot', updatedAt: '2026-11-01' },
    { retailer: 'Nykaa', title: 'Phone', imageUrl: null, price: 105000, mrp: 110000, discountPercent: 0, inStock: false, availabilityStatus: 'unknown', url: 'https://nykaa.com/p/1', source: 'live', updatedAt: '2026-11-30' },
    { retailer: 'Croma', title: 'Phone', imageUrl: null, price: 106000, mrp: 110000, discountPercent: 0, inStock: true, availabilityStatus: 'in_stock', url: 'https://croma.com/p/2', source: 'live', updatedAt: '2026-11-30' },
  ]);
  assert.equal(result.results.find((row) => row.retailer === 'Nykaa')?.price, 105000);
  assert.equal(result.results.find((row) => row.retailer === 'Nykaa')?.inStock, false);
  assert.equal(result.bestPrice, 106000);
  assert.equal(result.highestPrice, 106000);
});

test('keeps separate laptop RAM, storage and GPU variants', () => {
  const products = rankSearchProducts([
    { id: '512', title: 'Lenovo LOQ 16GB RAM 512GB SSD RTX 3050', brand: 'Lenovo', category: 'laptops', imageUrl: null, lowestPrice: 69999, mrp: null, discountPercent: 0, availableStores: ['Croma'], productUrl: null, retailerLinks: [], source: 'discovery' },
    { id: '1tb', title: 'Lenovo LOQ 16GB RAM 1TB SSD RTX 3050', brand: 'Lenovo', category: 'laptops', imageUrl: null, lowestPrice: 74999, mrp: null, discountPercent: 0, availableStores: ['Flipkart'], productUrl: null, retailerLinks: [], source: 'discovery' },
    { id: '4060', title: 'Lenovo LOQ 16GB RAM 512GB SSD RTX 4060', brand: 'Lenovo', category: 'laptops', imageUrl: null, lowestPrice: 89999, mrp: null, discountPercent: 0, availableStores: ['Reliance Digital'], productUrl: null, retailerLinks: [], source: 'discovery' },
  ], 'Lenovo LOQ');
  assert.equal(products.length, 3);
  assert.equal(incompatibleHardware('Laptop 16GB RAM 512GB SSD RTX 3050', 'Laptop 16GB RAM 1TB SSD RTX 3050'), true);
  assert.deepEqual(extractHardwareSpecifications('Lenovo LOQ RTX 3050 16GB RAM 1TB SSD'), { ram: '16GB', storage: '1024GB', gpu: 'RTX 3050' });
});

test('recognizes Indian retailer product pages and excludes editorial/social destinations', () => {
  assert.equal(identifyRetailer('https://www.flipkart.com/samsung-galaxy/p/itm123')?.name, 'Flipkart');
  assert.equal(identifyRetailer('https://reddit.com/r/IndiaTech/comments/example'), null);
  assert.equal(isProductListingUrl('https://shop.example.co.in/products/a-phone'), true);
  assert.equal(isProductListingUrl('https://shop.example.co.in/search?q=phone'), false);
  assert.equal(isIndianMarketListing('https://shop.example.co.in/products/a-phone'), true);
  assert.equal(isIndianMarketListing('https://shop.example.com/products/a-phone'), false);
  assert.equal(isIndianMarketListing('https://shop.example.com/products/a-phone', 'Price Rs. 999 in India'), true);
  assert.equal(inferIndianProductCategory('Lenovo LOQ RTX 3050 laptop'), 'laptops');
  assert.equal(inferIndianProductCategory('RTX 4060 graphics card'), 'pc-components');
});

test('discovers a public product listing on an unseeded Indian retailer domain', async () => {
  const original = globalThis.fetch;
  const html = '<h2 class="result__title"><a href="https://shop.example.co.in/products/apple-iphone-17-pro-max-256gb">Apple iPhone 17 Pro Max 256GB</a></h2><a class="result__snippet">Buy online for ₹1,49,900. In stock today.</a>';
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('duckduckgo.com/html')) return new Response(html, { status: 200 });
    if (url.includes('tirabeauty.com/ext/search')) return Response.json({ items: [] });
    if (url.includes('nykaa.com/app-api')) return Response.json({ response: { products: [] } });
    if (url.endsWith('/robots.txt')) return new Response('', { status: 404 });
    return new Response('<html></html>', { status: 200 });
  };
  try {
    const results = await discoverUniversalProducts('Apple iPhone 17 Pro Max');
    assert.equal(results.length, 1);
    assert.equal(results[0].category, 'smartphones');
    assert.equal(results[0].lowestPrice, 149900);
    assert.equal(results[0].source, 'discovery');
    assert.equal(results[0].availableStores[0], 'Example');
    assert.equal(results[0].retailerLinks[0].availabilityStatus, 'unknown');
    assert.ok(results[0].productUrl?.startsWith('https://shop.example.co.in/'));
  } finally { globalThis.fetch = original; }
});

test('does not treat an MRP-only snippet as the selling price', async () => {
  const original = globalThis.fetch;
  const html = '<h2 class="result__title"><a href="https://shop.example.co.in/products/apple-iphone-17-pro-max">Apple iPhone 17 Pro Max</a></h2><a class="result__snippet">MRP ₹1,49,900. Shop online.</a>';
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('duckduckgo.com/html')) return new Response(html, { status: 200 });
    if (url.endsWith('/robots.txt')) return new Response('', { status: 404 });
    return new Response('<html></html>', { status: 200 });
  };
  try {
    const results = await discoverUniversalProducts('Apple iPhone 17 Pro Max');
    assert.equal(results[0]?.lowestPrice, null);
    assert.equal(results[0]?.retailerLinks[0]?.price, null);
  } finally { globalThis.fetch = original; }
});

test('keeps a live API price but leaves omitted stock status unknown', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('raw.githubusercontent.com')) return Response.json({ products: {} });
    if (url.includes('tirabeauty.com/ext/search')) return Response.json({ items: [
      { id: 'tira-unknown', name: 'Acme Phone X', brand: { name: 'Acme' }, slug: 'acme-phone-x', price: { effective: { min: 12999 }, marked: { min: 14999 } } },
    ] });
    if (url.includes('nykaa.com/app-api')) return Response.json({ response: { products: [] } });
    if (url.includes('duckduckgo.com/html')) return new Response('<html></html>', { status: 200 });
    return new Response('', { status: 404 });
  };
  try {
    const response = await worker.fetch(new Request('https://worker.example/compare?q=Acme%20Phone%20X'));
    const body = await response.json();
    const tira = body.results.find((offer) => offer.retailer === 'Tira Beauty');
    assert.ok(tira);
    assert.equal(tira.price, 12999);
    assert.equal(tira.inStock, false);
    assert.equal(tira.availabilityStatus, 'unknown');
    assert.equal(tira.source, 'live');
    assert.equal(body.bestPrice, null);
  } finally { globalThis.fetch = original; }
});

test('GET /search returns multiple product results and validates short queries', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('raw.githubusercontent.com')) return Response.json({ products: {} });
    if (url.includes('tirabeauty.com/ext/search')) return Response.json({ items: [
      { id: 'phone-a', name: 'Acme Phone X 256GB', brand: { name: 'Acme' }, slug: 'acme-phone-x', price: { effective: { min: 12999 } }, sellable: true },
      { id: 'phone-b', name: 'Acme Phone X Pro 512GB', brand: { name: 'Acme' }, slug: 'acme-phone-x-pro', price: { effective: { min: 17999 } }, sellable: true },
    ] });
    if (url.includes('nykaa.com/app-api')) return Response.json({ response: { products: [] } });
    if (url.includes('duckduckgo.com/html')) return new Response('<html></html>', { status: 200 });
    return new Response('', { status: 404 });
  };
  try {
    const short = await worker.fetch(new Request('https://worker.example/search?q=a'));
    assert.equal(short.status, 400);
    const response = await worker.fetch(new Request('https://worker.example/search?q=Acme%20Phone'));
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.ok(body.total >= 2);
    assert.ok(body.products.every((item) => item.id && item.title && Array.isArray(item.availableStores)));
  } finally { globalThis.fetch = original; }
});
