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
  blinkit: { host: 'blinkit.com', search: (q) => `https://blinkit.com/s/?q=${encodeURIComponent(q)}` },
  dotandkey: { host: 'dotandkey.com', search: (q) => `https://www.dotandkey.com/search?q=${encodeURIComponent(q)}` },
  minimalist: { host: 'beminimalist.co', search: (q) => `https://beminimalist.co/search?q=${encodeURIComponent(q)}` },
  sephora: { host: 'sephora.nnnow.com', search: (q) => `https://sephora.nnnow.com/search?q=${encodeURIComponent(q)}` },
};

function storeKey(retailer: string) {
  const key = retailer.toLowerCase().replace(/[^a-z]/g, '');
  if (key === 'amazonindia') return 'amazon';
  if (key === 'tirabeauty') return 'tira';
  return key;
}

/**
 * Keep product URLs on their named retailer; replace homepage or invalid links with an exact-name search
 * or validated beauty retailer product URL.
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
    return product.officialUrl || stores.nykaa.search(query);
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
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    const path = url.pathname.toLowerCase();

    // Direct product URL patterns are NEVER search fallbacks
    if (
      (host.endsWith('nykaa.com') && path.includes('/p/')) ||
      (host.endsWith('tirabeauty.com') && path.includes('/product/')) ||
      (host.endsWith('amazon.in') && (path.includes('/dp/') || path.includes('/gp/product/'))) ||
      (host.endsWith('purplle.com') && path.includes('/product/')) ||
      (host.endsWith('myntra.com') && path.includes('/buy')) ||
      (host.endsWith('flipkart.com') && path.includes('/p/')) ||
      (host.endsWith('dotandkey.com') && path.includes('/products/') && !url.searchParams.has('q'))
    ) {
      return false;
    }

    if (
      path.includes('/search') ||
      (path === '/s' && url.searchParams.has('k')) ||
      (path.startsWith('/products') && url.searchParams.has('q'))
    ) {
      return true;
    }

    return ['q', 'k', 'search', 'text', 'searchvalue'].some((key) => url.searchParams.has(key))
      || (host.endsWith('myntra.com') && path.split('/').filter(Boolean).length === 1);
  } catch {
    return false;
  }
}
