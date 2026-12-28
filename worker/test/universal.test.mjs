import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { rankSearchProducts } from '../src/index.ts';

const request = async (route, env) =>
  (await worker.fetch(new Request('https://local/api/' + route), env)).json();

test('universal search filters missing and generic photos before limiting results', async t => {
  const products = Array.from({length: 35}, (_, i) => ({
    product_name: 'Hydrating Shampoo ' + i, brands: 'Brand' + (i % 10), code: String(i),
    image_front_url: i < 32 ? 'https://images.example/' + i + '.jpg'
      : [null, 'https://images.example/logo.png', 'https://images.example/placeholder.jpg'][i - 32],
  }));
  t.mock.method(globalThis, 'fetch', async url => String(url).includes('openbeautyfacts.org')
    ? Response.json({products}) : Response.json({}));
  const result = await request('search?q=shampoo', {SCRAPINGANT_KEY: 'mock'});
  assert.equal(result.total, 32);
  assert.ok(result.products.every(p => p.qualifies === false));
  assert.equal(new Set(result.products.map(p => p.brand)).size, 10);
  assert.ok(result.products.every(p => p.imageUrl.endsWith('.jpg') && !p.lowestPrice));
});

test('Minimalist suggestion miss uses official product JSON and shares Shopping across routes', async t => {
  let searches = 0, details = 0;
  const title = 'Minimalist Multi-Vitamin SPF 50 Sunscreen 50 g';
  const saved = new Map();
  const env = {SCRAPINGANT_KEY: 'mock', SERPAPI_KEY: 'mock', CATALOGUE_KV: {
    get: async k => saved.get(k), put: async (k,v) => saved.set(k,v),
  }};
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input);
    const target = url.searchParams.get('url') || '';
    if (target.includes('/search/suggest')) {
      assert.equal(new URL(target).searchParams.get('q').toLowerCase(), 'sunscreen');
      return Response.json({resources:{results:{products:[]}}});
    }
    if (target === 'https://beminimalist.co/products/multi-vitamin-spf-50.json') {
      return Response.json({product: {
        title: 'Multi-Vitamin SPF 50 Sunscreen', handle: 'multi-vitamin-spf-50',
        image: {src:'https://cdn.shopify.com/multi.jpg'},
        variants:[{id:55, title:'50 g', price:'379', compare_at_price:'399'}],
      }});
    }
    if (target.endsWith('/multi-vitamin-spf-50.js')) {
      return Response.json({variants:[{id:55, price:37900, available:true}]});
    }
    if (url.searchParams.get('engine') === 'google_shopping') {
      searches++;
      return Response.json({shopping_results:[{title, source:'Nykaa', extracted_price:350,
        product_link:'https://www.google.com/shopping/product/1', immersive_product_page_token:'mock'}]});
    }
    if (url.searchParams.get('engine') === 'google_immersive_product') {
      details++;
      return Response.json({product_results:{title,stores:[
        {name:'Nykaa',link:'https://www.nykaa.com/minimalist/p/123',extracted_price:350},
        {name:'Nykaa India',link:'https://nykaa.com/minimalist/p/123',extracted_price:350},
        {name:'Purplle',link:'https://www.purplle.com/product/minimalist',extracted_price:360},
        {name:'Unpriced',link:'https://www.myntra.com/123/buy'},
        {name:'Wrong size',title:title.replace('50 g','100 g'),link:'https://www.tirabeauty.com/product/minimalist',extracted_price:300},
      ]}});
    }
    return Response.json({});
  });
  const compare = await request('compare?q=Minimalist+Sunscreen', env);
  assert.equal(compare.results.length, 3);
  assert.equal(compare.bestPrice, null);
  assert.ok(compare.results.every(o => !o.verified && o.matchClassification === 'possible_match'));
  assert.ok(compare.results.some(o => o.url.endsWith('?variant=55')));
  const search = await request('search?q=minimalist+sunscreen', env);
  const product = search.products.find(p => p.offers.length === 3);
  assert.equal(product?.lowestPrice, 379);
  assert.equal(product.priceStatus, 'verified_live');
  const catalogue = await request('catalogue', env);
  assert.equal(catalogue.products[0].qualifies, true);
  assert.equal(catalogue.products[0].offers.length, 3);
  assert.deepEqual([searches, details], [1,1]);
});

test('unresolved thumbnail has no price, store or redirect', async t => {
  t.mock.method(globalThis, 'fetch', async input => String(input).includes('serpapi.com')
    ? Response.json({shopping_results:[{
      title:'Lakmé Matte Lipstick Shade 03', thumbnail:'https://img.example/lakme-03.jpg',
      source:'Nykaa', product_link:'https://www.google.com/shopping/product/03', extracted_price:399,
    }]}) : Response.json({}));
  const response = await request('search?q=lipstick', {SERPAPI_KEY:'mock', SCRAPINGANT_KEY:'mock'});
  assert.equal(response.total, 1);
  const [row] = response.products;
  assert.equal(row.lowestPrice, null);
  assert.equal(row.productUrl, null);
  assert.deepEqual(row.offers, []);
});

test('explicit shade and size conflicts cannot enter the comparison', async () => {
  const { normalizeCompareResults } = await import('../src/index.ts');
  const row = {
    retailer:'Nykaa', title:'Lakmé Lipstick Shade 04 3 g', variantDetected:'3 g',
    url:'https://www.nykaa.com/lipstick/p/123', price:420, mrp:500,
    source:'live', evidence:'retailer_api', inStock:true, updatedAt:new Date().toISOString(),
  };
  const compare = variant => normalizeCompareResults([row], 'Lakmé Lipstick', {brand:'Lakmé',variant});
  assert.equal(compare('Shade 03').results.length, 0);
  assert.equal(compare('5 g').results.length, 0);
  assert.equal(compare('3 g').results.length, 0);
});

test('three distinct direct prices outrank a cheaper two-store match with a duplicate', () => {
  const make = (brand, price, urls) => {
    const title = brand + ' Shampoo';
    return { title, brand, imageUrl: 'https://images.example/shampoo.jpg',
      offers: urls.map(url => ({ title, url, retailer: new URL(url).hostname, price,
        source: 'snapshot', updatedAt: new Date().toISOString() })) };
  };
  const pair = ['https://www.nykaa.com/shampoo/p/123', 'https://www.purplle.com/product/shampoo'];
  const rows = rankSearchProducts([
    make('Plum', 300, [...pair, pair[0].replace('www.', '')]),
    make('Minimalist', 500, [...pair, 'https://beminimalist.co/products/shampoo']),
  ], 'shampoo');
  assert.deepEqual(rows.map(p => [p.brand, p.qualifies]), [['Minimalist', true], ['Plum', false]]);
});

test('one Shopping feed ranks three distinct sellers first and keeps mismatched sizes tentative', async t => {
  const saved = new Map();
  const env = {SCRAPINGANT_KEY:'mock', SERPAPI_KEY:'mock', CATALOGUE_KV:{
    get: async key => saved.get(key), put: async (key,value) => saved.set(key,value),
  }};
  const title = 'Minimalist Sunscreen SPF 50 50 g';
  const thumbnail = 'https://images.example/minimalist.jpg';
  let searches = 0, details = 0;
  t.mock.method(globalThis, 'fetch', async input => {
    const engine = new URL(input).searchParams.get('engine');
    if (engine === 'google_shopping') {
      searches++;
      return Response.json({shopping_results:[
        {title:'Minimalist Sunscreen SPF 30 40 g', thumbnail},
        {title, thumbnail, source:'Nykaa', price:'₹399', product_link:'https://www.google.com/shopping/product/1', immersive_product_page_token:'token'},
        {title, source:'Tira', price:'₹410', link:'https://www.google.com/url?q=https%3A%2F%2Fwww.tirabeauty.com%2Fproduct%2Fminimalist'},
        {title, source:'Tira Beauty', price:'₹410', link:'https://www.tirabeauty.com/product/minimalist'},
        {title:title.replace('50 g','100 g'), source:'Amazon', price:'₹499', link:'https://www.amazon.in/dp/B09XYZ1234'},
      ]});
    }
    if (engine === 'google_immersive_product') {
      details++;
      return Response.json({product_results:{title, stores:[
        {name:'Nykaa', price:'₹399', link:'https://www.nykaa.com/minimalist/p/123'},
        {name:'Purplle', title:'Minimalist SPF50 Sunscreen 50g Online', price:'₹399',
          link:'https://www.google.com/url?url=https%3A%2F%2Fwww.purplle.com%2Fproduct%2Fminimalist'},
      ]}});
    }
    return Response.json({});
  });
  const search = await request('search?q=Minimalist+Sunscreen', env);
  assert.equal(search.products[0].qualifies, true);
  assert.equal(search.products[0].offers.length, 3);
  assert.equal(search.products.at(-1).qualifies, false);
  const result = await request('compare?q=Minimalist+Sunscreen', env);
  assert.equal(result.results.length, 4);
  assert.ok(result.results.every(row => !row.verified && row.verificationStatus === 'cached_live'));
  assert.equal(result.bestPrice, null);
  assert.deepEqual([searches,details], [1,1]);
});
