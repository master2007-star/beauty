import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker, { normalizeCompareResults, rankSearchProducts, extractPricesFromText } from '../src/index.ts';
import { fetchRetailer } from '../src/retailers.ts';
import { coversProductName } from '../src/feedQuality.ts';

const title = 'Minimalist Niacinamide Serum 30 ml';
const checked = new Date().toISOString();
test('only official product-page formulation evidence completes the Minimalist title match', () => {
  const product = '10% Niacinamide Face Serum with Zinc PCA';
  const retailerTitle = 'Minimalist Niacinamide 10% Face Serum';
  assert.equal(coversProductName(product, `Minimalist ${retailerTitle}`), false);
  assert.equal(coversProductName(product, `Minimalist ${retailerTitle} Official product-page All Ingredients: Niacinamide, Zinc PCA`), true);
});
const row = (retailer, price, mrp = null) => ({
  retailer, title, price, mrp, inStock: true, source: 'live', evidence: 'retailer_api',
  url: 'https://' + retailer + '.in/products/minimalist-niacinamide-serum',
  updatedAt: checked, variantDetected: '30 ml', brand: 'Minimalist',
});

test('drops audit prices before publishing rows, extrema or savings', () => {
  const compare = rows => normalizeCompareResults(rows, title);
  const pair = compare([row('amazon', 22, 1299), row('pharmacy', 910)]);
  assert.deepEqual(pair.results.map(o => o.price), [910]);
  assert.deepEqual(compare([row('amazon', 60270)]).results, []);
  const serum = compare([row('amazon', 159), row('high', 2900), row('a', 450), row('b', 569), row('c', 599)]);
  assert.deepEqual(serum.results.map(o => o.price), [450, 569, 599]);
  assert.deepEqual([serum.bestPrice, serum.highestPrice, serum.savings], [450, 599, 149]);
  assert.equal(extractPricesFromText('List price ₹1299').price, null);
});

test('search quotes retain a dated snapshot and exclude search URLs and implausible prices', () => {
  const snapshot = { ...row('nykaa', 910), source: 'snapshot', evidence: 'snapshot', verificationStatus: 'snapshot', matchClassification: 'possible_match' };
  const [result] = rankSearchProducts([{ id: 'serum', title, brand: 'Minimalist', quantity: '30 ml',
    availableStores: [], offers: [snapshot, { ...snapshot, price: 22, mrp: 1299 }, { ...snapshot, url: 'https://www.tirabeauty.com/search?q=serum' }] }], title);
  assert.equal(result.offers.length, 1);
  assert.deepEqual([result.lowestPrice, result.priceStatus, result.priceCheckedAt], [910, 'snapshot', checked]);
});

test('ships useful identity-only search results with every retailer restricted', async t => {
  const snapshot = JSON.parse(readFileSync(new URL('../../frontend/src/test/snapshot-2026-12-24.json', import.meta.url)));
  t.mock.method(globalThis, 'fetch', async url => String(url).includes('raw.githubusercontent.com')
    ? Response.json(snapshot) : new Response('', { status: 403 }));
  const search = async q => (await worker.fetch(new Request('https://local/api/search?q=' + encodeURIComponent(q)))).json();
  const sun = await search('sunscreen');
  assert.ok(sun.total >= 8 && sun.products.every(p => p.imageUrl));
  assert.ok(sun.products.every(p => !/…|\.{3}/.test(p.title) && !/sunscreen/i.test(p.brand)));
  for (const [query, brand] of [['Lakme','Lakmé'], ['Biore','Bioré'], ['Minimalist SPF50','Minimalist'], ['Dot and Key','Dot & Key']]) {
    const result = await search(query);
    assert.ok(result.products.every(p => p.brand === brand && p.imageUrl), query);
    // The offline discovery list has no photos for these three brands.
    if (brand === 'Minimalist') assert.ok(result.total >= 2);
    else assert.equal(result.total, 0);
  }
  const missing = await search('zzzzzz');
  assert.deepEqual(missing.products, []);
  assert.ok(missing.suggestions.length);
});

test('restricted APIs and discarded Watermelon snapshot do not report a retrieved Vitamin C+E offer', async t => {
  const snapshot = { updatedAt: checked, products: { wet: { productName: 'Watermelon Cooling Sunscreen SPF 50', brand: 'Dot & Key',
    offers: [{ storeId: 'nykaa', price: 399, purchaseUrl: 'https://www.nykaa.com/dot-key/p/123' }] } } };
  t.mock.method(globalThis, 'fetch', async url => String(url).includes('raw.githubusercontent.com')
    ? Response.json(snapshot) : new Response('', { status: 403 }));
  const body = await (await worker.fetch(new Request('https://local/api/compare?title=Dot+and+Key+Vitamin+C%2BE+Sunscreen'))).json();
  assert.deepEqual(body.results, []);
  assert.equal(body.bestPrice, null);
  assert.ok(body.retailerStatuses.some(s => s.retailer === 'Nykaa' && s.status === 'restricted'));
  assert.ok(body.retailerStatuses.every(s => s.status !== 'retrieved'));
});

test('retailer reads retry transient failures once and respect access restrictions', async t => {
  for (const [first, attempts] of [[502,2], [503,2], [0,2], [403,1], [429,1], ['captcha',1]]) {
    let calls = 0;
    const mock = t.mock.method(globalThis, 'fetch', async (_url, options) => {
      assert.ok(options.signal instanceof AbortSignal);
      if (++calls > 1) return Response.json({});
      if (!first) throw new TypeError('Disconnected');
      return new Response(first === 'captcha' ? 'Verify you are human' : '', { status: first === 'captcha' ? 503 : first });
    });
    await fetchRetailer('https://www.nykaa.com/p/1');
    assert.equal(calls, attempts);
    mock.mock.restore();
  }
});

test('cold catalogue uses dated exact snapshot rows and excludes unproven images and sizes', async t => {
  const snapshot = JSON.parse(readFileSync(new URL('../../frontend/src/test/snapshot-2026-12-24.json', import.meta.url)));
  t.mock.method(Date, 'now', () => Date.parse(snapshot.updatedAt) + 4 * 86400000);
  t.mock.method(globalThis, 'fetch', async () => Response.json(snapshot));
  const catalogue = async () => (await worker.fetch(new Request('https://worker.example/api/catalogue'), {})).json();
  const body = await catalogue();
  assert.equal(body.total, 14);
  // These older matched titles do not confirm pH 5.5 or glycolic acid.
  assert.ok(body.products.every(p => !['prod-10','prod-11'].includes(p.id)));
  assert.ok(body.products.every(p => p.imageUrl && p.priceStatus === 'snapshot' && p.lowestPrice > 0));
  assert.ok(!body.products.some(p => p.id === 'prod-14'));
  snapshot.products['prod-03'].offers[0].matchedVariant = '50 ml';
  assert.ok(!(await catalogue()).products.some(p => p.id === 'prod-03'));
});
