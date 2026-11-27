import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.ts';
import { parsePrice, normalizeCompareResults, rankSearchProducts } from '../src/index.ts';

const snapshot = {
  updatedAt: '2026-11-27T12:00:00.000Z',
  products: {
    dotkey: {
      productId: 'catalog-dotkey', productName: 'Watermelon Cooling Sunscreen SPF 50', brand: 'Dot & Key', imageUrl: 'https://img.example/dotkey.jpg',
      offers: [
        { storeId: 'tira', storeName: 'Tira Beauty', price: '₹334', originalPrice: '₹595', inStock: true, purchaseUrl: 'https://www.tirabeauty.com/product/dot-key-sunscreen' },
        { storeId: 'nykaa', storeName: 'Nykaa', price: 399, originalPrice: 595, inStock: true, purchaseUrl: 'https://www.nykaa.com/dot-key/p/123' },
      ],
    },
  },
};

function installFetchMock() {
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('raw.githubusercontent.com')) return Response.json(snapshot);
    if (url.includes('tirabeauty.com/ext/search')) return Response.json({ items: [
      { id: 'tira-dotkey', name: 'Dot & Key Watermelon Cooling Sunscreen SPF 50', brand: { name: 'Dot & Key' }, slug: 'dot-key-watermelon-sunscreen', price: { effective: { min: 349 }, marked: { min: 595 } }, medias: [{ url: 'https://img.example/tira.jpg' }], sellable: true },
      { id: 'tira-lip', name: 'Dot & Key Gloss Boss Lip Tint', brand: { name: 'Dot & Key' }, slug: 'dot-key-lip-tint', price: { effective: { min: 299 }, marked: { min: 399 } }, sellable: true },
    ] });
    if (url.includes('nykaa.com/app-api/index.php/products/search')) return Response.json({ response: { products: [
      { id: 123, title: 'Dot & Key Watermelon Sunscreen SPF 50', brand: 'Dot & Key', final_price: 359, mrp: 595, imageUrl: 'https://img.example/nykaa.jpg', is_saleable: true },
    ] } });
    return new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } });
  };
  return () => { globalThis.fetch = original; };
}

test('parses Indian currency and rejects zero or malformed prices', () => {
  assert.equal(parsePrice('₹1,499'), 1499);
  assert.equal(parsePrice('Rs. 1.2k'), 1200);
  assert.equal(parsePrice('0'), null);
  assert.equal(parsePrice('not a price'), null);
});

test('ranks and deduplicates product search results', () => {
  const products = rankSearchProducts([
    { id: 'one', title: 'Watermelon Cooling Sunscreen SPF 50', brand: 'Dot & Key', category: 'beauty', imageUrl: null, lowestPrice: 399, mrp: 595, discountPercent: 33, availableStores: ['Nykaa'], productUrl: null, source: 'snapshot' },
    { id: 'two', title: 'Dot & Key Watermelon Cooling Sunscreen SPF 50 PA++++', brand: 'Dot & Key', category: 'beauty', imageUrl: 'https://img.example/item.jpg', lowestPrice: 334, mrp: 595, discountPercent: 44, availableStores: ['Tira Beauty'], productUrl: 'https://www.tirabeauty.com/product/item', source: 'live' },
    { id: 'three', title: 'Laneige Lip Sleeping Mask', brand: 'Laneige', category: 'beauty', imageUrl: null, lowestPrice: 1200, mrp: 1400, discountPercent: 14, availableStores: ['Nykaa'], productUrl: null, source: 'snapshot' },
  ], 'Dot & Key sunscreen');
  assert.equal(products.length, 1);
  assert.equal(products[0].lowestPrice, 334);
  assert.deepEqual(products[0].availableStores.sort(), ['Nykaa', 'Tira Beauty'].sort());
});

test('normalizes retailer prices, keeps in-stock best deal, and computes savings', () => {
  const result = normalizeCompareResults([
    { retailer: 'Nykaa', title: 'Item', imageUrl: null, price: 599, mrp: 799, discountPercent: 0, inStock: true, url: 'https://www.nykaa.com/p/1', source: 'snapshot', updatedAt: '' },
    { retailer: 'Tira Beauty', title: 'Item', imageUrl: null, price: 399, mrp: 799, discountPercent: 0, inStock: true, url: 'https://www.tirabeauty.com/product/1', source: 'live', updatedAt: '' },
    { retailer: 'Purplle', title: 'Item', imageUrl: null, price: 0, mrp: null, discountPercent: 0, inStock: true, url: '', source: 'live', updatedAt: '' },
  ]);
  assert.equal(result.bestPrice, 399);
  assert.equal(result.highestPrice, 599);
  assert.equal(result.savings, 200);
  assert.equal(result.results.length, 2);
  assert.equal(result.results[0].discountPercent, 50);
});

test('GET /api/search returns multiple catalog and live products with images', async () => {
  const restore = installFetchMock();
  try {
    const response = await worker.fetch(new Request('https://worker.example/api/search?q=Dot%20Key%20sunscreen'));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.query, 'Dot Key sunscreen');
    assert.ok(body.total >= 2);
    assert.ok(body.products.some((item) => item.imageUrl));
    assert.ok(body.products.every((item) => item.id && item.title && Array.isArray(item.availableStores)));
  } finally { restore(); }
});

test('GET /api/compare?title and id returns exact selected catalog matches and normalized savings', async () => {
  const restore = installFetchMock();
  try {
    const response = await worker.fetch(new Request('https://worker.example/api/compare?title=Dot%20Key%20Watermelon%20Cooling%20Sunscreen&id=catalog-dotkey'));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.ok(body.results.length >= 2);
    assert.equal(body.bestPrice, 334);
    assert.ok(body.results.every((offer) => offer.price > 0 && offer.url.startsWith('https://')));
  } finally { restore(); }
});
