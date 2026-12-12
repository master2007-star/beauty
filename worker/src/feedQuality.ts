// Shared by the Worker and browser, including when reading older cached payloads.
export function foldProductText(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\bdot\s*(?:&|and)\s*key\b/g, 'dot key')
    .replace(/\bspf\s*(\d+)/g, 'spf $1')
    .replace(/(\d)(ml|gm?|grams?)\b/g, '$1 $2')
    .replace(/['’]/g, '');
}

export function coversProductName(requested: string, listed: string): boolean {
  const words = (value: string) => foldProductText(value).split(/[^a-z0-9%]+/).filter(Boolean);
  const listing = new Set(words(listed));
  return words(requested).every(word => ['and', 'with', 'for', 'the', 'pa'].includes(word) || listing.has(word));
}

type Quote = { price: number; mrp?: number | null; originalPrice?: number; title?: string };

export function plausibleQuote(row: Quote) {
  const mrp = row.mrp ?? row.originalPrice;
  const ceiling = /sunscreen|\bspf\s*\d|shampoo/i.test(row.title || '') ? 15_000 : 50_000;
  return Number.isFinite(row.price) && row.price > 0 && row.price <= ceiling
    && (!mrp || (row.price >= mrp * 0.05 && row.price <= mrp));
}

// Use one vote per retailer to keep repeated listings from shifting the median.
export function plausibleQuotes<T extends Quote>(rows: T[], retailer: (row: T) => string): T[] {
  const valid = rows.filter(plausibleQuote);
  const peers = new Map<string, number>();
  for (const row of valid) peers.set(retailer(row), row.price);
  if (peers.size < 2) return valid;
  const prices = [...peers.values()].sort((a, b) => a - b);
  if (prices.length === 2 && prices[1] > prices[0] * 3) return [];
  const middle = Math.floor(prices.length / 2);
  const median = prices.length % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2;
  return valid.filter(row => row.price >= median / 3 && row.price <= median * 3);
}
