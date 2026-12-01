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
      { id: 'tira-dotkey', name: 'Dot & Key Watermelon Cooling Sunscreen SPF 50 50 g', brand: { name: 'Dot & Key' }, slug: 'dot-key-watermelon-sunscreen-50-g', price: { effective: { min: 349 }, marked: { min: 595 } }, medias: [{ url: 'https://img.example/tira.jpg' }], sellable: true },
      { id: 'tira-minimalist', name: 'Minimalist Sunscreen SPF 50 PA++++ 50 g', brand: { name: 'Minimalist' }, slug: 'minimalist-sunscreen-spf-50-50-g', price: { effective: { min: 399 }, marked: { min: 545 } }, medias: [{ url: 'https://img.example/minimalist.jpg' }], sellable: true },
      { id: 'tira-lip', name: 'Dot & Key Gloss Boss Lip Tint', brand: { name: 'Dot & Key' }, slug: 'dot-key-lip-tint', price: { effective: { min: 299 }, marked: { min: 399 } }, sellable: true },
    ] });
    if (url.includes('nykaa.com/app-api/index.php/products/search')) return Response.json({ response: { products: [
      { id: 123, title: 'Dot & Key Watermelon Sunscreen SPF 50 50 g', brand: 'Dot & Key', final_price: 359, mrp: 595, imageUrl: 'https://img.example/nykaa.jpg', is_saleable: true },
      { id: 124, title: 'Aqualogica Glow+ Dewy Sunscreen SPF 50 50 g', brand: 'Aqualogica', final_price: 329, mrp: 449, imageUrl: 'https://img.example/aqualogica.jpg', is_saleable: true },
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

test('best price excludes possible snippet offers and wrong-size variants', () => {
  const result = normalizeCompareResults([
    { retailer: 'Nykaa', title: 'Dot & Key Watermelon Sunscreen SPF 50 50 g', imageUrl: null, price: 399, mrp: 595, discountPercent: 0, inStock: true, url: 'https://www.nykaa.com/dot-key/p/123', source: 'live', evidence: 'retailer_api', brand: 'Dot & Key', variantDetected: '50 g', updatedAt: '' },
    { retailer: 'Amazon India', title: 'Dot & Key Watermelon Sunscreen SPF 50', imageUrl: null, price: 299, mrp: 595, discountPercent: 0, inStock: true, url: 'https://www.amazon.in/dp/B09XYZ1234', source: 'live', evidence: 'search_snippet', brand: 'Dot & Key', updatedAt: '' },
    { retailer: 'Purplle', title: 'Dot & Key Watermelon Sunscreen SPF 50 100 g', imageUrl: null, price: 249, mrp: 595, discountPercent: 0, inStock: true, url: 'https://www.purplle.com/product/dot-key-sunscreen-100-g', source: 'live', evidence: 'retailer_api', brand: 'Dot & Key', variantDetected: '100 g', updatedAt: '' },
  ], 'Dot & Key Watermelon Sunscreen', { brand: 'Dot & Key', variant: '50 g' });
  assert.equal(result.bestPrice, 399);
  assert.equal(result.results.find((offer) => offer.retailer === 'Amazon India')?.matchClassification, 'possible_match');
  assert.equal(result.results.some((offer) => offer.retailer === 'Purplle'), false);
});

test('GET /api/search returns multiple catalog and live products with images', async () => {
  const restore = installFetchMock();
  try {
    const response = await worker.fetch(new Request('https://worker.example/api/search?q=sunscreen'));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.query, 'sunscreen');
    assert.ok(body.total >= 3);
    assert.ok(new Set(body.products.map((item) => item.brand)).size >= 3);
    assert.ok(body.products.every((item) => /sunscreen|spf/i.test(item.title)));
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
    assert.equal(body.bestPrice, 349);
    assert.equal(body.results.find((offer) => offer.retailer === 'Tira Beauty')?.source, 'live');
    assert.ok(body.results.every((offer) => offer.price > 0 && offer.url.startsWith('https://')));
  } finally { restore(); }
});

test('rejects non-beauty queries with empty results and clear beauty-only message', async () => {
  const resSearch = await worker.fetch(new Request('https://worker.example/api/search?q=iPhone%2017%20Pro%20Max'));
  assert.equal(resSearch.status, 200);
  const searchBody = await resSearch.json();
  assert.deepEqual(searchBody.products, []);
  assert.equal(searchBody.total, 0);
  assert.equal(searchBody.message, 'Only beauty, skincare, haircare, and makeup products are supported');

  const resCompare = await worker.fetch(new Request('https://worker.example/api/compare?title=Lenovo%20LOQ%20RTX%203050'));
  assert.equal(resCompare.status, 200);
  const compareBody = await resCompare.json();
  assert.deepEqual(compareBody.results, []);
  assert.equal(compareBody.message, 'Only beauty, skincare, haircare, and makeup products are supported');
});

test('dynamically identifies Indian beauty retailers and filters non-retailer domains', () => {
  assert.equal(identifyRetailerFromUrl('https://www.nykaa.com/dot-key/p/123')?.name, 'Nykaa');
  assert.equal(identifyRetailerFromUrl('https://blinkit.com/prn/dot-key/prid/507411')?.name, 'Blinkit');
  assert.equal(identifyRetailerFromUrl('https://www.dotandkey.com/products/watermelon-sunscreen')?.name, 'Dot & Key');
  assert.equal(identifyRetailerFromUrl('https://www.youtube.com/watch?v=123'), null);
  assert.equal(identifyRetailerFromUrl('https://www.flipkart.com/'), null);
});

test('detects beauty categories and extracts public JSON-LD INR metadata without bypassing blocks', () => {
  assert.equal(detectProductCategory('Cetaphil Gentle Skin Cleanser'), 'skincare');
  assert.equal(detectProductCategory('Maybelline Sky High Mascara'), 'makeup');
  assert.equal(detectProductCategory('Minimalist Hair Growth Serum'), 'haircare');
  assert.equal(detectProductCategory('YSL Libre Eau de Parfum'), 'fragrance');

  const blocked = isBlockedResponse(403, '<html>Verify you are human</html>');
  assert.equal(blocked.blocked, true);

  const html = `<html><head><script type="application/ld+json">{"@type":"Product","name":"Dot & Key Watermelon Sunscreen","offers":{"priceCurrency":"INR","price":"445","highPrice":"595","availability":"https://schema.org/InStock"}}</script></head><body>Net Quantity: 50 g</body></html>`;
  const meta = extractPublicProductMetadata(html, parsePrice);
  assert.equal(meta.title, 'Dot & Key Watermelon Sunscreen');
  assert.equal(meta.price, 445);
  assert.equal(meta.mrp, 595);
  assert.equal(meta.size, '50 g');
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
      return new Response(null, { status: 302, headers: { location: 'https://www.amazon.in/dp/B09XYZ1234?utm_source=google&srsltid=12345' } });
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
