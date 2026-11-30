import { RETAILER_DIRECTORY, retailerNameFromUrl, retailerSearchUrl } from '../lib/retailers.ts';

interface ProductIdentity {
  name: string;
  brand: string;
  officialUrl?: string;
}

const stores: Record<string, { host: string; search: (query: string) => string }> = {
  nykaa: { host: 'nykaa.com', search: (q) => `https://www.nykaa.com/search/result/?q=${encodeURIComponent(q)}` },
  tira: { host: 'tirabeauty.com', search: (q) => `https://www.tirabeauty.com/search?q=${encodeURIComponent(q)}` },
  purplle: { host: 'purplle.com', search: (q) => `https://www.purplle.com/search?q=${encodeURIComponent(q)}` },
  myntra: { host: 'myntra.com', search: (q) => `https://www.myntra.com/${encodeURIComponent(q.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}` },
  amazon: { host: 'amazon.in', search: (q) => `https://www.amazon.in/s?k=${encodeURIComponent(q)}` },
};

function storeKey(retailer: string) {
  const key = retailer.toLowerCase().replace(/[^a-z]/g, '');
  return key === 'amazonindia' ? 'amazon' : key;
}

/** Keep exact links on the named merchant; otherwise create a merchant-specific search link. */
export function getRetailerProductUrl(product: ProductIdentity, retailer: string, candidate?: string): string {
  const store = stores[storeKey(retailer)];
  const directoryEntry = RETAILER_DIRECTORY.find((entry) =>
    entry.name.toLowerCase() === retailer.toLowerCase() || entry.id === storeKey(retailer)
  );
  const query = `${product.brand} ${product.name}`.trim();

  try {
    const url = new URL(candidate || '');
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    const allowedHosts = store ? [store.host] : directoryEntry?.domains || [];
    const seededHostMatch = allowedHosts.some((domain) => host === domain || host.endsWith(`.${domain}`));
    const discoveredName = retailerNameFromUrl(url.href);
    const discoveredNameMatch = !store && !directoryEntry &&
      discoveredName?.toLowerCase().replace(/[^a-z0-9]/g, '') === retailer.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (url.protocol === 'https:' && url.pathname !== '/' && (seededHostMatch || discoveredNameMatch)) {
      return url.href;
    }
  } catch {
    // Missing or malformed candidates fall back to a retailer-specific search.
  }

  if (store) return store.search(query);
  if (directoryEntry) return directoryEntry.searchUrl(query);
  return retailerSearchUrl(retailer, query);
}

export function isProductSearchUrl(candidate: string): boolean {
  try {
    const url = new URL(candidate);
    return ['q', 'k', 'search', 'text'].some((key) => url.searchParams.has(key))
      || (url.hostname.endsWith('myntra.com') && url.pathname.split('/').filter(Boolean).length === 1);
  } catch {
    return false;
  }
}
