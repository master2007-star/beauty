export interface RetailerDirectoryEntry {
  id: string;
  name: string;
  domains: string[];
  searchUrl: (query: string) => string;
}

const encode = (query: string) => encodeURIComponent(query.trim());

export const RETAILER_DIRECTORY: RetailerDirectoryEntry[] = [
  { id: 'amazon', name: 'Amazon India', domains: ['amazon.in'], searchUrl: (q) => `https://www.amazon.in/s?k=${encode(q)}` },
  { id: 'flipkart', name: 'Flipkart', domains: ['flipkart.com'], searchUrl: (q) => `https://www.flipkart.com/search?q=${encode(q)}` },
  { id: 'croma', name: 'Croma', domains: ['croma.com'], searchUrl: (q) => `https://www.croma.com/searchB?q=${encode(q)}` },
  { id: 'reliance-digital', name: 'Reliance Digital', domains: ['reliancedigital.in'], searchUrl: (q) => `https://www.reliancedigital.in/search?q=${encode(q)}` },
  { id: 'vijay-sales', name: 'Vijay Sales', domains: ['vijaysales.com'], searchUrl: (q) => `https://www.vijaysales.com/search?q=${encode(q)}` },
  { id: 'tatacliq', name: 'Tata CLiQ', domains: ['tatacliq.com'], searchUrl: (q) => `https://www.tatacliq.com/search/?searchCategory=all&text=${encode(q)}` },
  { id: 'myntra', name: 'Myntra', domains: ['myntra.com'], searchUrl: (q) => `https://www.myntra.com/${q.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` },
  { id: 'ajio', name: 'AJIO', domains: ['ajio.com'], searchUrl: (q) => `https://www.ajio.com/search/?text=${encode(q)}` },
  { id: 'nykaa', name: 'Nykaa', domains: ['nykaa.com'], searchUrl: (q) => `https://www.nykaa.com/search/result/?q=${encode(q)}` },
  { id: 'tira', name: 'Tira', domains: ['tirabeauty.com'], searchUrl: (q) => `https://www.tirabeauty.com/search?q=${encode(q)}` },
  { id: 'purplle', name: 'Purplle', domains: ['purplle.com'], searchUrl: (q) => `https://www.purplle.com/search?q=${encode(q)}` },
  { id: 'jiomart', name: 'JioMart', domains: ['jiomart.com'], searchUrl: (q) => `https://www.jiomart.com/search/${encode(q)}` },
  { id: 'meesho', name: 'Meesho', domains: ['meesho.com'], searchUrl: (q) => `https://www.meesho.com/search?q=${encode(q)}` },
  { id: 'snapdeal', name: 'Snapdeal', domains: ['snapdeal.com'], searchUrl: (q) => `https://www.snapdeal.com/search?keyword=${encode(q)}` },
  { id: 'bigbasket', name: 'BigBasket', domains: ['bigbasket.com'], searchUrl: (q) => `https://www.bigbasket.com/ps/?q=${encode(q)}` },
  { id: 'blinkit', name: 'Blinkit', domains: ['blinkit.com'], searchUrl: (q) => `https://blinkit.com/s/?q=${encode(q)}` },
  { id: 'zepto', name: 'Zepto', domains: ['zeptonow.com'], searchUrl: (q) => `https://www.zeptonow.com/search?query=${encode(q)}` },
];

const ignoredHosts = new Set([
  'google.com', 'bing.com', 'duckduckgo.com', 'yahoo.com', 'youtube.com',
  'facebook.com', 'instagram.com', 'wikipedia.org', 'reddit.com',
]);

export function retailerNameFromUrl(candidate: string): string | null {
  try {
    const host = new URL(candidate).hostname.toLowerCase().replace(/^www\./, '');
    const known = RETAILER_DIRECTORY.find((entry) =>
      entry.domains.some((domain) => host === domain || host.endsWith(`.${domain}`))
    );
    if (known) return known.name;
    if (ignoredHosts.has(host) || !host.includes('.')) return null;
    const labels = host.split('.');
    const root = labels.length > 2 && ['co', 'com', 'net', 'org'].includes(labels.at(-2) || '')
      ? labels.at(-3) : labels.at(-2);
    if (!root || root.length < 3 || /^\d+$/.test(root)) return null;
    return root.split(/[-_]/).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
  } catch {
    return null;
  }
}

export function retailerSearchUrl(retailer: string, query: string): string {
  const normalized = retailer.toLowerCase().replace(/[^a-z0-9]/g, '');
  const known = RETAILER_DIRECTORY.find((entry) =>
    entry.id.replace(/[^a-z0-9]/g, '') === normalized ||
    entry.name.toLowerCase().replace(/[^a-z0-9]/g, '') === normalized
  );
  if (known) return known.searchUrl(query);
  return `https://www.google.com/search?q=${encodeURIComponent(`site:${retailer} ${query}`)}`;
}

export function retailerDirectoryEntryForUrl(candidate: string): RetailerDirectoryEntry | undefined {
  try {
    const host = new URL(candidate).hostname.toLowerCase().replace(/^www\./, '');
    return RETAILER_DIRECTORY.find((entry) =>
      entry.domains.some((domain) => host === domain || host.endsWith(`.${domain}`))
    );
  } catch {
    return undefined;
  }
}
