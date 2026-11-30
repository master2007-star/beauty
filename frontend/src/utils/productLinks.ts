interface ProductIdentity {
  name: string;
  brand: string;
  officialUrl?: string;
}

const stores: Record<string, { host: string; search: (query: string) => string }> = {
  nykaa: { host: 'nykaa.com', search: (q) => `https://www.nykaa.com/search/result/?q=${encodeURIComponent(q)}` },
  tira: { host: 'tirabeauty.com', search: (q) => `https://www.tirabeauty.com/search?q=${encodeURIComponent(q)}` },
  purplle: { host: 'purplle.com', search: (q) => `https://www.purplle.com/search?q=${encodeURIComponent(q)}` },
  myntra: { host: 'myntra.com', search: (q) => `https://www.myntra.com/${encodeURIComponent(q.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''))}` },
  amazon: { host: 'amazon.in', search: (q) => `https://www.amazon.in/s?k=${encodeURIComponent(q)}` },
};

const dynamicRetailerSearch: Record<string, { host: string; search: (query: string) => string }> = {
  flipkart: { host: 'flipkart.com', search: (q) => `https://www.flipkart.com/search?q=${encodeURIComponent(q)}` },
  croma: { host: 'croma.com', search: (q) => `https://www.croma.com/searchB?q=${encodeURIComponent(q)}%3Arelevance` },
  reliancedigital: { host: 'reliancedigital.in', search: (q) => `https://www.reliancedigital.in/search?q=${encodeURIComponent(q)}:relevance` },
  vijaysales: { host: 'vijaysales.com', search: (q) => `https://www.vijaysales.com/search/${encodeURIComponent(q)}` },
  tatacliq: { host: 'tatacliq.com', search: (q) => `https://www.tatacliq.com/search/?searchCategory=all&text=${encodeURIComponent(q)}` },
  ajio: { host: 'ajio.com', search: (q) => `https://www.ajio.com/search/?text=${encodeURIComponent(q)}` },
  mdcomputers: { host: 'mdcomputers.in', search: (q) => `https://mdcomputers.in/index.php?route=product/search&search=${encodeURIComponent(q)}` },
  primeabgb: { host: 'primeabgb.com', search: (q) => `https://www.primeabgb.com/?s=${encodeURIComponent(q)}&post_type=product` },
  vedantcomputers: { host: 'vedantcomputers.com', search: (q) => `https://www.vedantcomputers.com/index.php?route=product/search&search=${encodeURIComponent(q)}` },
};

function storeKey(retailer: string) {
  const key = retailer.toLowerCase().replace(/[^a-z]/g, '');
  if (key === 'amazonindia') return 'amazon';
  if (key === 'tirabeauty') return 'tira';
  return key;
}

/**
 * Keep product URLs on their named retailer; replace homepage or invalid links with an exact-name search
 * or validated dynamic Indian retailer product URL.
 */
export function getRetailerProductUrl(product: ProductIdentity, retailer: string, candidate?: string): string {
  const key = storeKey(retailer);
  const store = stores[key];
  const query = `${product.brand} ${product.name}`.trim();

  if (!store) {
    const dynamicStore = dynamicRetailerSearch[key];
    if (candidate) {
      try {
        const url = new URL(candidate);
        const host = url.hostname.replace(/^www\./, '').toLowerCase();
        if (
          url.protocol === 'https:' &&
          host &&
          url.pathname !== '/' &&
          (!dynamicStore || host === dynamicStore.host || host.endsWith(`.${dynamicStore.host}`))
        ) {
          return url.href;
        }
      } catch {
        // Fall through to store search
      }
    }
    if (dynamicStore) return dynamicStore.search(query);
    return product.officialUrl || stores.amazon.search(query);
  }

  try {
    const url = new URL(candidate || '');
    const host = url.hostname.replace(/^www\./, '');
    if (url.protocol === 'https:' && (host === store.host || host.endsWith(`.${store.host}`)) && url.pathname !== '/') {
      return url.href;
    }
  } catch {
    // A missing or malformed URL needs a product-specific destination.
  }
  return store.search(query);
}

export function isProductSearchUrl(candidate: string): boolean {
  try {
    const url = new URL(candidate);
    return ['q', 'k', 'search', 'text', 'searchvalue'].some((key) => url.searchParams.has(key))
      || (url.hostname.endsWith('myntra.com') && url.pathname.split('/').filter(Boolean).length === 1);
  } catch {
    return false;
  }
}
