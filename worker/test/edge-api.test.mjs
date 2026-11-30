import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.ts';
import { parsePrice, normalizeCompareResults, rankSearchProducts } from '../src/index.ts';
import { detectProductCategory, extractPublicProductMetadata, identifyRetailerFromUrl, isBlockedResponse, matchChunkToRetailer, unwrapGroundingRedirect } from '../src/retailers.ts';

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

test('dynamically identifies Indian retailers and filters non-retailer domains', () => {
  assert.equal(identifyRetailerFromUrl('https://www.croma.com/samsung-galaxy-s26/p/123')?.name, 'Croma');
  assert.equal(identifyRetailerFromUrl('https://mdcomputers.in/rtx-3050.html')?.name, 'MDComputers');
  assert.equal(identifyRetailerFromUrl('https://www.indiatoyshop.in/product/lego-123')?.name, 'Indiatoyshop');
  assert.equal(identifyRetailerFromUrl('https://www.youtube.com/watch?v=123'), null);
  assert.equal(identifyRetailerFromUrl('https://www.flipkart.com/'), null);
});

test('detects product categories and extracts public JSON-LD INR metadata without bypassing blocks', () => {
  assert.equal(detectProductCategory('Samsung Galaxy S26 Ultra 256GB'), 'smartphones');
  assert.equal(detectProductCategory('Lenovo LOQ RTX 3050'), 'laptops');
  assert.equal(detectProductCategory('Nike Air Force 1 Shoes'), 'footwear');
  assert.equal(detectProductCategory('Cetaphil Gentle Skin Cleanser'), 'beauty');

  const blocked = isBlockedResponse(403, '<html>Verify you are human</html>');
  assert.equal(blocked.blocked, true);

  const html = `<html><head><script type="application/ld+json">{"@type":"Product","name":"Lenovo LOQ RTX 3050","offers":{"priceCurrency":"INR","price":"69990","highPrice":"89990","availability":"https://schema.org/InStock"}}</script></head></html>`;
  const meta = extractPublicProductMetadata(html, parsePrice);
  assert.equal(meta.title, 'Lenovo LOQ RTX 3050');
  assert.equal(meta.price, 69990);
  assert.equal(meta.mrp, 89990);
  assert.equal(meta.inStock, true);
});

test('matches Gemini grounding chunks by title/uri and unwraps vertexaisearch redirects to direct product URLs', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('generativelanguage.googleapis.com')) {
      return Response.json({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify({
                offers: [
                  { retailer: 'Amazon India', title: 'Dot & Key Watermelon Sunscreen SPF 50', price: 425, mrp: 595, inStock: true, url: '' },
                  { retailer: 'Purplle', title: 'Dot & Key Watermelon Sunscreen SPF 50', price: 440, mrp: 595, inStock: true, url: '' },
                ],
              }),
            }],
          },
          groundingMetadata: {
            groundingChunks: [
              { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/az-1', title: 'amazon.in' } },
              { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/pp-1', title: 'purplle.com' } },
            ],
          },
        }],
      });
    }
    if (url.includes('vertexaisearch.cloud.google.com/grounding-api-redirect/az-1')) {
      return new Response(null, { status: 302, headers: { location: 'https://www.amazon.in/dp/B09XYZ1234' } });
    }
    if (url.includes('vertexaisearch.cloud.google.com/grounding-api-redirect/pp-1')) {
      return new Response(null, { status: 302, headers: { location: 'https://www.purplle.com/product/dot-and-key-watermelon-sunscreen' } });
    }
    if (url.includes('raw.githubusercontent.com')) return Response.json({ products: {} });
    return new Response('<html></html>', { status: 200 });
  };

  try {
    assert.equal(matchChunkToRetailer('https://vertexaisearch.cloud.google.com/grounding-api-redirect/az-1', 'amazon.in')?.name, 'Amazon India');
    const unwrapped = await unwrapGroundingRedirect('https://vertexaisearch.cloud.google.com/grounding-api-redirect/az-1');
    assert.equal(unwrapped, 'https://www.amazon.in/dp/B09XYZ1234');

    const res = await worker.fetch(
      new Request('https://worker.example/api/compare?title=Dot%20Key%20Watermelon%20Sunscreen'),
      { GEMINI_API_KEY: 'test-key' }
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    const amazon = body.results.find((r) => r.retailer === 'Amazon India');
    const purplle = body.results.find((r) => r.retailer === 'Purplle');
    assert.equal(amazon?.url, 'https://www.amazon.in/dp/B09XYZ1234');
    assert.equal(amazon?.inStock, true);
    assert.equal(amazon?.source, 'live');
    assert.equal(purplle?.url, 'https://www.purplle.com/product/dot-and-key-watermelon-sunscreen');
  } finally {
    globalThis.fetch = original;
  }
});
