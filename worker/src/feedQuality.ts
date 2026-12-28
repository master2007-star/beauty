// Shared by the Worker and browser, including when reading older cached payloads.

const BEAUTY_TYPO_MAP: Array<[RegExp, string]> = [
  [/\bdot\s*(?:&|and|n)\s*key\b/gi, 'dot & key'],
  [/\bdr\.?\s*sheths?\b/gi, "dr. sheth's"],
  [/\bre['’]?e?q[ue]*i?l\b/gi, "re'equil"],
  [/\bmin[ia]*m[ia]*list\b/gi, 'minimalist'],
  [/\bderma\s*co\b/gi, 'the derma co'],
  [/\baqualog[ia]*ca?\b/gi, 'aqualogica'],
  [/\bfoxtal[ea]?\b/gi, 'foxtale'],
  [/\bwish\s*car[ea]?\b/gi, 'wishcare'],
  [/\bmam[ae]*\s*earth\b/gi, 'mamaearth'],
  [/\bbella\s*vit[ae]\b/gi, 'bella vita'],
  [/\bplum\s*goodnes+\b/gi, 'plum'],
  [/\bsuns[cr]*e+n\b|\bsunblock\b|\bsun\s+protection\b/gi, 'sunscreen'],
  [/\bniaci[anm]*i?de\b/gi, 'niacinamide'],
  [/\bhyal[uo]*r[ao]*nic\b/gi, 'hyaluronic'],
  [/\bsalic[iy]*l[iy]*c\b/gi, 'salicylic'],
  [/\bceramid[es]*\b/gi, 'ceramide'],
  [/\bretin[ao]l\b/gi, 'retinol'],
  [/\bvit(?:amin)?\s*-?\s*c\b/gi, 'vitamin c'],
  [/\bmoist[uo]*ri[sz]e?r?\b/gi, 'moisturiser'],
  [/\bcl[ea]*ns[ea]*r\b|\bface\s*wash\b/gi, 'cleanser'],
  [/\bshamp+o+\b/gi, 'shampoo'],
  [/\bcond[it]*ion[ea]*r\b/gi, 'conditioner'],
  [/\blip\s*sti[ck]+\b/gi, 'lipstick'],
  [/\bfound[at]*ion\b/gi, 'foundation'],
  [/\bmascar+a?\b/gi, 'mascara'],
  [/\bp[ea]rf[uo]*m[ea]?\b|\bparf[uo]*m\b|\bfrag[ra]*nce\b/gi, 'perfume'],
  [/\bser[uo]*m\b/gi, 'serum'],
  [/\bton[ea]*r\b/gi, 'toner'],
];

/** Normalize common Indian beauty brand and category typos for search and matching. */
export function correctBeautyTypos(text: string): string {
  let out = String(text || '').trim();
  for (const [pattern, replacement] of BEAUTY_TYPO_MAP) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/\s+/g, ' ').trim();
}

export function foldProductText(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\bdot\s*(?:&|and|n)\s*key\b/g, 'dot key')
    .replace(/\bspf\s*(\d+)/g, 'spf $1')
    .replace(/(\d)(ml|gm?|grams?)\b/g, '$1 $2')
    .replace(/['’]/g, '');
}

export function coversProductName(requested: string, listed: string): boolean {
  const words = (value: string) => foldProductText(value).split(/[^a-z0-9%]+/).filter(Boolean);
  const listing = new Set(words(listed));
  return words(requested).every(word => ['and', 'with', 'for', 'the', 'pa'].includes(word) || listing.has(word));
}

/** Reject empty, non-HTTPS, placeholder, stock-photo, and data URL images. */
export function isValidProductImageUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/placeholder|(?:^|[/_.-])(?:generic|demo|logo|banner|missing|default|dummy)(?:[/_.?-]|$)|no[-_]?image|default[-_]?product|fallback|unsplash\.com|pexels\.com|shutterstock|via\.placeholder|^data:/i.test(trimmed)) {
    return false;
  }
  if (trimmed.startsWith('/images/products/')) return true;
  try {
    const parsed = new URL(trimmed.startsWith('//') ? `https:${trimmed}` : trimmed);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function isMultipackOrBundleText(text: string): boolean {
  return /\b(?:combo|duo|trio|bundle|gift\s*set|kit|routine|pack\s*of\s*\d+|set\s*of\s*\d+|twin\s*pack|value\s*pack|buy\s*\d+\s*get\s*\d+|bogo)\b|\d+\s*[x×*]\s*\d+|\d+\s*(?:gm?|ml|kg|l)\s*[+x×*]\s*\d+/i.test(
    String(text || '')
  );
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
