import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOpenBeautyFacts, parseSerpApiShopping, parseSerperShopping } from '../src/freeApis.ts';
import worker from '../src/index.ts';

test('Open Beauty Facts keeps only named branded products with their own image', () => {
  const rows = parseOpenBeautyFacts({ products: [
    { code: '123', product_name_en: 'Niacinamide 10% Serum', brands: 'Minimalist', quantity: '30 ml', image_front_url: 'https://images.openbeautyfacts.org/a.jpg' },
    { code: '124', product_name: '', brands: 'Garnier', image_front_url: 'https://images.openbeautyfacts.org/b.jpg' },
    { code: '125', product_name: 'No Image Cream', brands: 'Plum' },
    { code: '126', product_name: 'No Brand Cream', image_front_url: 'https://images.openbeautyfacts.org/c.jpg' },
  ] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].brand, 'Minimalist');
  assert.equal(rows[0].catalogueSource, 'open_beauty_facts');
  assert.equal('price' in rows[0], false);
});

test('SerpApi shopping keeps INR retailer rows and drops Google redirects', () => {
  const rows = parseSerpApiShopping({ shopping_results: [
    { title: 'Minimalist Niacinamide Serum 30 ml', source: 'Nykaa', extracted_price: 599, extracted_old_price: 699, link: 'https://www.nykaa.com/p/1', thumbnail: 'https://img.example/a.jpg' },
    { title: 'Minimalist Niacinamide Serum 30 ml', source: 'Google', extracted_price: 499, link: 'https://www.google.com/shopping/product/1' },
    { title: 'No price row', source: 'Amazon.in', link: 'https://www.amazon.in/dp/1' },
  ] }, new Date('2026-12-28T00:00:00Z'));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].price, 599);
  assert.equal(rows[0].mrp, null); // Old selling price is not proof of MRP.
  assert.equal(rows[0].variantDetected, '30 ml');
  assert.equal(rows[0].evidence, 'google_shopping');
});

test('Serper shopping parses price text and size', () => {
  const rows = parseSerperShopping({ shopping: [
    { title: 'Dot & Key Sunscreen 50 g', source: 'Purplle', price: '₹334', link: 'https://www.purplle.com/product/x', imageUrl: 'https://img.example/b.jpg' },
  ] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].price, 334);
  assert.equal(rows[0].variantDetected, '50 g');
});

test('health reports free API configuration without leaking keys', async () => {
  const response = await worker.fetch(new Request('https://worker.example/health'), {
    SERPAPI_KEY: 'secret-value', SCRAPINGANT_KEY: 'secret-value-2',
  });
  const body = await response.json();
  assert.equal(body.serpapiConfigured, true);
  assert.equal(body.scrapingantConfigured, true);
  assert.equal(body.openBeautyFacts, true);
  assert.equal(JSON.stringify(body).includes('secret-value'), false);
});

test('search merges Open Beauty Facts products with images and no invented price', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('openbeautyfacts.org')) return Response.json({ products: [
      { code: '999', product_name_en: 'COSRX Niacinamide 15 Serum', brands: 'COSRX', quantity: '20 ml', image_front_url: 'https://images.openbeautyfacts.org/cosrx.jpg' },
    ] });
    if (url.includes('raw.githubusercontent.com')) return Response.json({ products: {} });
    return new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } });
  };
  try {
    const response = await worker.fetch(new Request('https://worker.example/api/search?q=niacinamide%20serum'), {});
    const body = await response.json();
    const row = body.products.find(p => p.catalogueSource === 'open_beauty_facts');
    assert.ok(row, 'expected an Open Beauty Facts product in search results');
    assert.equal(row.imageUrl, 'https://images.openbeautyfacts.org/cosrx.jpg');
    assert.equal(row.lowestPrice, null);
    assert.deepEqual(row.offers, []);
  } finally {
    globalThis.fetch = original;
  }
});
