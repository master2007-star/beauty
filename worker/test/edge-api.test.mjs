import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.ts';
import { extractPricesFromText, extractSizeText, parsePrice, normalizeCompareResults, rankSearchProducts } from '../src/index.ts';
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
      { id: 'tira-plum', name: 'Plum Green Tea Sunscreen SPF 50 50 g', brand: { name: 'Plum' }, slug: 'plum-sunscreen-spf-50-50-g', price: { effective: { min: 319 }, marked: { min: 499 } }, sellable: true },
      { id: 'tira-aqualogica', name: 'Aqualogica Glow+ Dewy Sunscreen SPF 50 50 g', brand: { name: 'Aqualogica' }, slug: 'aqualogica-sunscreen-spf-50-50-g', price: { effective: { min: 329 }, marked: { min: 449 } }, sellable: true },
      { id: 'tira-lip', name: 'Dot & Key Gloss Boss Lip Tint', brand: { name: 'Dot & Key' }, slug: 'dot-key-lip-tint', price: { effective: { min: 299 }, marked: { min: 399 } }, sellable: true },
    ] });
    if (url.includes('nykaa.com/app-api/index.php/products/search')) return Response.json({ response: { products: [
      { id: 123, title: 'Dot & Key Watermelon Sunscreen SPF 50 50 g', brand: 'Dot & Key', final_price: 359, mrp: 595, imageUrl: 'https://img.example/nykaa.jpg', is_saleable: true },
      { id: 124, title: 'The Derma Co 1% Hyaluronic Sunscreen SPF 50 50 g', brand: 'The Derma Co', final_price: 339, mrp: 499, imageUrl: 'https://img.example/dermaco.jpg', is_saleable: true },
      { id: 125, title: 'WishCare Niacinamide Sunscreen SPF 50 50 g', brand: 'WishCare', final_price: 299, mrp: 399, imageUrl: 'https://img.example/wishcare.jpg', is_saleable: true },
      { id: 126, title: 'Deconstruct Gel Sunscreen SPF 50 50 g', brand: 'Deconstruct', final_price: 349, mrp: 499, imageUrl: 'https://img.example/deconstruct.jpg', is_saleable: true },
      { id: 127, title: 'Hyphen All I Need Sunscreen SPF 50 50 g', brand: 'Hyphen', final_price: 359, mrp: 549, imageUrl: 'https://img.example/hyphen.jpg', is_saleable: true },
      { id: 128, title: 'Beauty of Joseon Relief Sun Sunscreen SPF 50 50 g', brand: 'Beauty of Joseon', final_price: 899, mrp: 1200, imageUrl: 'https://img.example/boj.jpg', is_saleable: true },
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

test('extracts selling price separately from MRP and tolerates percent titles', () => {
  assert.deepEqual(extractPricesFromText('Flipkart ₹445 ₹387 13% off'), { price: 387, mrp: 445 });
  assert.deepEqual(extractPricesFromText('M.R.P. ₹595 Selling price ₹387'), { price: 387, mrp: 595 });
  assert.equal(extractSizeText('The Derma Co 1% Hyaluronic Sunscreen 50 g'), '50 g');
});

test('ranks and deduplicates product search results', () => {
  const products = rankSearchProducts([
    { id: 'one', title: 'Watermelon Cooling Sunscreen SPF 50', brand: 'Dot & Key', category: 'beauty', imageUrl: null, lowestPrice: 399, mrp: 595, discountPercent: 33, availableStores: ['Nykaa'], productUrl: null, source: 'snapshot' },
    { id: 'two', title: 'Dot & Key Watermelon Cooling Sunscreen SPF 50 PA++++', brand: 'Dot & Key', category: 'beauty', imageUrl: 'https://img.example/item.jpg', lowestPrice: 334, mrp: 595, discountPercent: 44, availableStores: ['Tira Beauty'], productUrl: 'https://www.tirabeauty.com/product/item', source: 'live', quantity: '50 g', offers: [{retailer:'Tira Beauty', title:'Dot & Key Watermelon Cooling Sunscreen SPF 50 50 g', price:334, mrp:595, inStock:true, url:'https://www.tirabeauty.com/product/item', source:'live', evidence:'retailer_api', matchClassification:'verified_match', verificationStatus:'verified_live', variantDetected:'50 g', updatedAt:new Date().toISOString()}] },
    { id: 'three', title: 'Laneige Lip Sleeping Mask', brand: 'Laneige', category: 'beauty', imageUrl: null, lowestPrice: 1200, mrp: 1400, discountPercent: 14, availableStores: ['Nykaa'], productUrl: null, source: 'snapshot' },
  ], 'Dot & Key sunscreen');
  assert.equal(products.length, 1);
  assert.equal(products[0].lowestPrice, 334);
  assert.deepEqual(products[0].availableStores.sort(), ['Nykaa', 'Tira Beauty'].sort());
});

test('normalizes retailer prices, keeps in-stock best deal, and computes savings', () => {
  const result = normalizeCompareResults([
    { retailer: 'Nykaa', title: 'Minimalist Niacinamide Serum 30 ml', imageUrl: null, price: 599, mrp: 799, discountPercent: 0, inStock: true, url: 'https://www.nykaa.com/p/1', source: 'snapshot', updatedAt: new Date().toISOString() },
    { retailer: 'Tira Beauty', title: 'Minimalist Niacinamide Serum 30 ml', imageUrl: null, price: 399, mrp: 799, discountPercent: 0, inStock: true, url: 'https://www.tirabeauty.com/product/1', source: 'live', evidence: 'retailer_api', updatedAt: new Date().toISOString() },
    { retailer: 'Purplle', title: 'Minimalist Niacinamide Serum 30 ml', imageUrl: null, price: 0, mrp: null, discountPercent: 0, inStock: true, url: '', source: 'live', updatedAt: new Date().toISOString() },
  ], 'Minimalist Niacinamide Serum 30 ml');
  assert.equal(result.bestPrice, 399);
  assert.equal(result.highestPrice, 399);
  assert.equal(result.savings, 0);
  assert.equal(result.results.length, 2);
  assert.equal(result.results[0].discountPercent, 50);
});

test('best price excludes possible snippet offers and wrong-size variants', () => {
  const result = normalizeCompareResults([
    { retailer: 'Nykaa', title: 'Dot & Key Watermelon Sunscreen SPF 50 50 g', imageUrl: null, price: 399, mrp: 595, discountPercent: 0, inStock: true, url: 'https://www.nykaa.com/dot-key/p/123', source: 'live', evidence: 'retailer_api', brand: 'Dot & Key', variantDetected: '50 g', updatedAt: new Date().toISOString() },
    { retailer: 'Amazon India', title: 'Dot & Key Watermelon Sunscreen SPF 50', imageUrl: null, price: 299, mrp: 595, discountPercent: 0, inStock: true, url: 'https://www.amazon.in/dp/B09XYZ1234', source: 'live', evidence: 'search_snippet', brand: 'Dot & Key', updatedAt: new Date().toISOString() },
    { retailer: 'Purplle', title: 'Dot & Key Watermelon Sunscreen SPF 50 100 g', imageUrl: null, price: 249, mrp: 595, discountPercent: 0, inStock: true, url: 'https://www.purplle.com/product/dot-key-sunscreen-100-g', source: 'live', evidence: 'retailer_api', brand: 'Dot & Key', variantDetected: '100 g', updatedAt: new Date().toISOString() },
  ], 'Dot & Key Watermelon Sunscreen', { brand: 'Dot & Key', variant: '50 g' });
  assert.equal(result.bestPrice, 399);
  assert.equal(result.results.find((offer) => offer.retailer === 'Amazon India')?.matchClassification, 'possible_match');
  assert.equal(result.results.some((offer) => offer.retailer === 'Purplle'), false);
});

test('best price excludes combo, cross-brand, and search-link offers', () => {
  const result = normalizeCompareResults([
    { retailer: 'Myntra', title: 'Dot & Key Watermelon Cooling Sunscreen SPF 50 50 g', imageUrl: null, price: 387, mrp: 595, discountPercent: 0, inStock: true, url: 'https://www.myntra.com/face-sunscreen/dot--key/21404558/buy', source: 'live', evidence: 'product_page', brand: 'Dot & Key', variantDetected: '50 g', updatedAt: new Date().toISOString() },
    { retailer: 'Nykaa', title: 'Dot & Key Watermelon Sunscreen Combo Pack of 2 50 g', imageUrl: null, price: 299, mrp: 595, discountPercent: 0, inStock: true, url: 'https://www.nykaa.com/dot-key-combo/p/456', source: 'live', evidence: 'retailer_api', brand: 'Dot & Key', variantDetected: '50 g', updatedAt: new Date().toISOString() },
    { retailer: 'Tira Beauty', title: 'Minimalist Sunscreen SPF 50 50 g', imageUrl: null, price: 249, mrp: 545, discountPercent: 0, inStock: true, url: 'https://www.tirabeauty.com/product/minimalist-sunscreen-50-g', source: 'live', evidence: 'retailer_api', brand: 'Minimalist', variantDetected: '50 g', updatedAt: new Date().toISOString() },
    { retailer: 'Amazon India', title: 'Dot & Key Watermelon Sunscreen SPF 50 50 g', imageUrl: null, price: 199, mrp: 595, discountPercent: 0, inStock: true, url: 'https://www.amazon.in/s?k=Dot+Key+Sunscreen', source: 'live', evidence: 'retailer_api', brand: 'Dot & Key', variantDetected: '50 g', updatedAt: new Date().toISOString() },
  ], 'Dot & Key Watermelon Sunscreen', { brand: 'Dot & Key', variant: '50 g' });
  assert.equal(result.bestPrice, 387);
  assert.equal(result.results.some((offer) => offer.retailer === 'Nykaa'), false);
  assert.equal(result.results.some((offer) => offer.retailer === 'Tira Beauty'), false);
  assert.equal(result.results.some((offer) => offer.retailer === 'Amazon India'), false);
  assert.equal(result.searchLinks[0].url, 'https://www.amazon.in/s?k=Dot+Key+Sunscreen');
});

test('GET /api/search returns multiple catalog and live products with images', async () => {
  const restore = installFetchMock();
  try {
    const response = await worker.fetch(new Request('https://worker.example/api/search?q=sunscreen'));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.query, 'sunscreen');
    assert.ok(body.total >= 8);
    assert.ok(new Set(body.products.map((item) => item.brand)).size >= 6);
    assert.ok(body.products.every((item) => /sunscreen|spf/i.test(item.title)));
    assert.ok(body.products.some((item) => item.imageUrl));
    assert.ok(body.products.every((item) => item.id && item.title && Array.isArray(item.availableStores)));
  } finally { restore(); }
});

test('GET /api/compare?title and id returns exact selected catalog matches and normalized savings', async () => {
  const restore = installFetchMock();
  try {
    const response = await worker.fetch(new Request('https://worker.example/api/compare?title=Dot%20Key%20Watermelon%20Cooling%20Sunscreen&id=catalog-dotkey&variant=50g'));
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
  assert.equal(meta.mrp, null);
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
    if (url.includes('amazon.in/dp/') || url.includes('purplle.com/product/')) {
      return new Response('<script type="application/ld+json">' + JSON.stringify({ '@type': 'Product', name: 'Dot & Key Watermelon Sunscreen SPF 50', offers: { price: 425, priceCurrency: 'INR', availability: 'https://schema.org/InStock' } }) + '</script>');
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

test('exact variants reject small quantity differences and missing stock is not in stock', async () => {
  const { sizesAreCompatible } = await import('../src/index.ts');
  assert.equal(sizesAreCompatible('50 g','55 g'),false);
  assert.equal(sizesAreCompatible('50 g','50 gm'),true);
  const meta=extractPublicProductMetadata('<script type="application/ld+json">{"@type":"Product","name":"Example Sunscreen 50 g","offers":{"price":"499","priceCurrency":"INR"}}</script>',parsePrice);
  assert.equal(meta.inStock,false);
});

test('retailer API stock and selling price take precedence over page metadata for the same listing', () => {
  const api = {retailer:'Nykaa',title:'Dot & Key Watermelon Sunscreen 50 g',brand:'Dot & Key',imageUrl:null,price:399,mrp:499,discountPercent:20,inStock:true,url:'https://www.nykaa.com/sunscreen/p/123',source:'live',evidence:'retailer_api',updatedAt:new Date().toISOString()};
  const page = {...api, price:299, url:api.url + '?utm_source=search', evidence:'product_page'};
  const target = {brand:'Dot & Key', variant:'50 g'};
  assert.equal(normalizeCompareResults([page, api], api.title, target).bestPrice, 399);
  const soldOut = normalizeCompareResults([page, {...api,inStock:false}], api.title, target);
  assert.equal(soldOut.bestPrice, null);
  assert.equal(soldOut.results[0].inStock, false);
  assert.equal(normalizeCompareResults([{...page, retailer:'Tira Beauty', url:'https://www.tirabeauty.com/product/dot-key-watermelon-50g'}], api.title, target).bestPrice, null);
});

test('best price requires fresh product-page or retailer API evidence', () => {
  const offer = {retailer:'Nykaa',title:'Minimalist Sunscreen 50 g',imageUrl:null,price:399,mrp:499,discountPercent:20,inStock:true,url:'https://www.nykaa.com/sunscreen/p/123',source:'live',evidence:'retailer_api',updatedAt:new Date().toISOString()};
  assert.equal(normalizeCompareResults([offer], offer.title).bestPrice,399);
  for (const change of [{updatedAt:''},{updatedAt:'2020-01-01T00:00:00Z'},{source:'snapshot'},{evidence:'search_snippet'},{inStock:false}]) {
    assert.equal(normalizeCompareResults([{...offer,...change}], offer.title).bestPrice,null);
  }
  assert.equal(rankSearchProducts([{id:'category',title:'Sunscreen',brand:'Buy',category:'skincare',productUrl:'https://www.flipkart.com/sunscreen/pr?sid=xrh',availableStores:[],offers:[]}],'sunscreen').length,0);
});

test('extracts pack sizes next to SPF and PA ratings', () => {
  assert.equal(extractSizeText('Sunscreen SPF 50 PA++++ 50 g'), '50 g');
  assert.equal(extractSizeText('Dot & Key Watermelon Sunscreen SPF 50 50 g'), '50 g');
  assert.equal(extractSizeText('SPF 50 g gel 100 ml'), '100 ml');
  assert.equal(extractSizeText('Sunscreen PA++++'), undefined);
});

test('a sunscreen query without a size keeps both 4 g and 15 g as possible matches', () => {
  const query = 'Biore UV Aqua Rich Sunscreen';
  const offer = {
    retailer: 'Flipkart', title: `${query} SPF 50 PA++++ 4 g`, brand: 'Biore',
    imageUrl: null, price: 1626, mrp: null, discountPercent: 0, inStock: true,
    url: 'https://www.flipkart.com/biore-uv-aqua-rich-sunscreen/p/itm123abc',
    source: 'live', evidence: 'product_page', variantDetected: '4 g', updatedAt: new Date().toISOString(),
  };
  const small = normalizeCompareResults([offer], query);
  assert.equal(small.results[0].matchClassification, 'possible_match');
  assert.equal(small.bestPrice, null);

  const full = normalizeCompareResults([{ ...offer, title: `${query} SPF 50 PA++++ 15 g`, variantDetected: '15 g' }], query);
  assert.equal(full.results[0].matchClassification, 'possible_match');
  assert.equal(full.bestPrice, null);
  assert.equal(normalizeCompareResults(full.results, query, { variant: '15 g' }).bestPrice, 1626);
});

test('excludes a Dot & Key snapshot from Lakme sunscreen results', () => {
  const result = normalizeCompareResults([{
    retailer: 'Nykaa', title: 'Dot & Key Watermelon Sunscreen 50 g', brand: 'Dot & Key',
    imageUrl: null, price: 399, mrp: null, discountPercent: 0, inStock: true,
    url: 'https://www.nykaa.com/dot-key-watermelon-sunscreen/p/123',
    source: 'snapshot', evidence: 'snapshot', updatedAt: new Date().toISOString(),
  }], 'Lakme Sun Expert Water Light Sunscreen');
  assert.deepEqual(result.results, []);
  assert.equal(result.bestPrice, null);
});

test('keeps an exact Lakme snapshot as a possible match', () => {
  const query = 'Lakme Sun Expert Water Light Sunscreen 100 g';
  const result = normalizeCompareResults([{
    retailer: 'Nykaa', title: query, brand: 'Lakme',
    imageUrl: null, price: 399, mrp: null, discountPercent: 0, inStock: true,
    url: 'https://www.nykaa.com/lakme-sun-expert-water-light-sunscreen/p/456',
    source: 'snapshot', evidence: 'snapshot', updatedAt: new Date().toISOString(),
  }], query);
  assert.equal(result.results[0].matchClassification, 'possible_match');
  assert.equal(result.results[0].verificationStatus, 'snapshot');
  assert.equal(result.bestPrice, null);
});
