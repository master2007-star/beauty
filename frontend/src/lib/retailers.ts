import type { ProductCategory, Subcategory } from '../types';

export interface RetailerRegistryEntry {
  id: string;
  name: string;
  domain: string;
  aliases?: string[];
  categories: ProductCategory[];
  searchUrlTemplate?: (query: string) => string;
  accentColor: string;
  isSeeded: boolean;
}

export const UNSUPPORTED_BEAUTY_MESSAGE =
  'Only beauty, skincare, haircare, and makeup products are supported';

const NON_BEAUTY_PATTERN =
  /\b(iphone|samsung galaxy|galaxy s\d|galaxy z|oneplus|pixel \d|redmi|poco|iqoo|smartphone|mobile phone|5g phone|laptop|macbook|thinkpad|ideapad|loq|vivobook|zenbook|rtx\s*\d+|gtx\s*\d+|radeon|ryzen|core i[3579]|motherboard|graphics card|processor|ssd|nvme|ps5|playstation|xbox|nintendo|switch|refrigerator|fridge|washing machine|air conditioner|microwave|television|smart tv|sofa|mattress|car tire|tyre|dashcam|sneaker|running shoe|nike shoe|adidas shoe)\b/i;

export function isNonBeautyQuery(query: string): boolean {
  return NON_BEAUTY_PATTERN.test(query.trim());
}

const BLOCKED_AGGREGATOR_DOMAINS = new Set([
  'google.com',
  'google.co.in',
  'bing.com',
  'yahoo.com',
  'duckduckgo.com',
  'youtube.com',
  'youtu.be',
  'facebook.com',
  'instagram.com',
  'twitter.com',
  'x.com',
  'pinterest.com',
  'reddit.com',
  'quora.com',
  'wikipedia.org',
  'linkedin.com',
]);

const SEEDED_RETAILERS: RetailerRegistryEntry[] = [
  {
    id: 'nykaa',
    name: 'Nykaa',
    domain: 'nykaa.com',
    aliases: ['nykaa', 'nykaa.com'],
    categories: ['skincare', 'makeup', 'haircare', 'bodycare'],
    searchUrlTemplate: (q) => `https://www.nykaa.com/search/result/?q=${encodeURIComponent(q)}`,
    accentColor: '#FC2779',
    isSeeded: true,
  },
  {
    id: 'tira',
    name: 'Tira Beauty',
    domain: 'tirabeauty.com',
    aliases: ['tira', 'tira beauty', 'tirabeauty'],
    categories: ['skincare', 'makeup', 'haircare', 'bodycare'],
    searchUrlTemplate: (q) => `https://www.tirabeauty.com/search?q=${encodeURIComponent(q)}`,
    accentColor: '#671A37',
    isSeeded: true,
  },
  {
    id: 'purplle',
    name: 'Purplle',
    domain: 'purplle.com',
    aliases: ['purplle', 'purplle.com'],
    categories: ['skincare', 'makeup', 'haircare', 'bodycare'],
    searchUrlTemplate: (q) => `https://www.purplle.com/search?q=${encodeURIComponent(q)}`,
    accentColor: '#78206E',
    isSeeded: true,
  },
  {
    id: 'myntra',
    name: 'Myntra',
    domain: 'myntra.com',
    aliases: ['myntra', 'myntra.com'],
    categories: ['skincare', 'makeup', 'haircare', 'bodycare'],
    searchUrlTemplate: (q) =>
      `https://www.myntra.com/${encodeURIComponent(q.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''))}`,
    accentColor: '#EE5F73',
    isSeeded: true,
  },
  {
    id: 'amazon',
    name: 'Amazon India',
    domain: 'amazon.in',
    aliases: ['amazon india', 'amazon.in', 'amazon'],
    categories: ['skincare', 'makeup', 'haircare', 'bodycare'],
    searchUrlTemplate: (q) => `https://www.amazon.in/s?k=${encodeURIComponent(q)}`,
    accentColor: '#FF9900',
    isSeeded: true,
  },
  {
    id: 'flipkart',
    name: 'Flipkart',
    domain: 'flipkart.com',
    aliases: ['flipkart', 'flipkart.com'],
    categories: ['skincare', 'makeup', 'haircare', 'bodycare'],
    searchUrlTemplate: (q) => `https://www.flipkart.com/search?q=${encodeURIComponent(q)}`,
    accentColor: '#2874F0',
    isSeeded: true,
  },
  {
    id: 'blinkit',
    name: 'Blinkit',
    domain: 'blinkit.com',
    aliases: ['blinkit', 'blinkit.com'],
    categories: ['skincare', 'makeup', 'haircare', 'bodycare'],
    searchUrlTemplate: (q) => `https://blinkit.com/s/?q=${encodeURIComponent(q)}`,
    accentColor: '#F8CB46',
    isSeeded: true,
  },
  {
    id: 'sephora',
    name: 'Sephora India',
    domain: 'sephora.nnnow.com',
    aliases: ['sephora', 'sephora india'],
    categories: ['skincare', 'makeup', 'haircare', 'bodycare'],
    accentColor: '#111111',
    isSeeded: true,
  },
  {
    id: 'dotandkey',
    name: 'Dot & Key',
    domain: 'dotandkey.com',
    aliases: ['dot & key', 'dotandkey'],
    categories: ['skincare', 'bodycare'],
    accentColor: '#FF5470',
    isSeeded: true,
  },
  {
    id: 'minimalist',
    name: 'Minimalist',
    domain: 'beminimalist.co',
    aliases: ['minimalist', 'beminimalist'],
    categories: ['skincare', 'haircare'],
    accentColor: '#1F261E',
    isSeeded: true,
  },
];

const dynamicRegistry = new Map<string, RetailerRegistryEntry>(
  SEEDED_RETAILERS.map((entry) => [entry.domain, entry])
);

export function extractCanonicalDomain(input: string): string | null {
  try {
    const parsed = new URL(input.startsWith('http') ? input : `https://${input}`);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (!host || !host.includes('.')) return null;
    if (BLOCKED_AGGREGATOR_DOMAINS.has(host)) return null;
    return host;
  } catch {
    return null;
  }
}

export function isValidProductUrl(candidate: string | null | undefined): boolean {
  if (!candidate) return false;
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (!host || BLOCKED_AGGREGATOR_DOMAINS.has(host)) return false;
    if (url.pathname === '/' || url.pathname === '') return false;
    return true;
  } catch {
    return false;
  }
}

function titleCaseDomain(domain: string): string {
  const base = domain.split('.')[0] || domain;
  return base
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function registerDiscoveredRetailer(
  urlOrDomain: string,
  displayName?: string,
  category: ProductCategory = 'skincare'
): RetailerRegistryEntry | null {
  const domain = extractCanonicalDomain(urlOrDomain);
  if (!domain) return null;

  const existing =
    findRetailerByDomainOrName(domain) ||
    (displayName ? findRetailerByDomainOrName(displayName) : undefined);
  if (existing) {
    if (!existing.categories.includes(category)) {
      existing.categories = [...existing.categories, category];
    }
    return existing;
  }

  const id = domain.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const entry: RetailerRegistryEntry = {
    id,
    name: displayName?.trim() || titleCaseDomain(domain),
    domain,
    aliases: displayName ? [displayName.toLowerCase(), domain] : [domain],
    categories: [category],
    accentColor: '#285C43',
    isSeeded: false,
  };
  dynamicRegistry.set(domain, entry);
  return entry;
}

export function findRetailerByDomainOrName(nameOrDomain: string): RetailerRegistryEntry | undefined {
  const clean = nameOrDomain.trim().toLowerCase();
  if (!clean) return undefined;

  const domain = extractCanonicalDomain(clean);
  if (domain && dynamicRegistry.has(domain)) {
    return dynamicRegistry.get(domain);
  }

  for (const entry of dynamicRegistry.values()) {
    if (
      entry.id === clean ||
      entry.domain === clean ||
      entry.name.toLowerCase() === clean ||
      entry.aliases?.some((a) => a === clean)
    ) {
      return entry;
    }
    if (domain && (domain === entry.domain || domain.endsWith(`.${entry.domain}`))) {
      return entry;
    }
  }
  return undefined;
}

export function getRetailersForCategory(category: ProductCategory | 'all'): RetailerRegistryEntry[] {
  const all = [...dynamicRegistry.values()];
  if (category === 'all') return all;
  const matched = all.filter((r) => r.categories.includes(category));
  return matched.length > 0 ? matched : all.slice(0, 7);
}

export function getAllRegisteredRetailers(): RetailerRegistryEntry[] {
  return [...dynamicRegistry.values()];
}

export function retailerNameFromUrl(url: string): string {
  const domain = extractCanonicalDomain(url);
  if (!domain) return 'Retailer';
  const found = findRetailerByDomainOrName(domain);
  if (found) return found.name;
  return titleCaseDomain(domain);
}

export interface DetectedQueryIntent {
  category: ProductCategory;
  subcategory: Subcategory;
  brand?: string;
  modelTokens: string[];
  specs: {
    size?: string;
  };
}

const KNOWN_BEAUTY_BRANDS = [
  'Dot & Key',
  'Minimalist',
  'Cetaphil',
  'CeraVe',
  'La Roche-Posay',
  'Laneige',
  'COSRX',
  'Maybelline',
  "L'Oreal",
  'MAC',
  'Rare Beauty',
  'Plum',
  'Lakme',
  'Biotique',
  'Bioderma',
  'Neutrogena',
  'Nivea',
  'Foxtale',
  'The Derma Co',
  'Aqualogica',
  'Mamaearth',
  'Sol de Janeiro',
  'Kosas',
  'Fenty Beauty',
  'Charlotte Tilbury',
];

export function detectQueryIntent(query: string): DetectedQueryIntent {
  const text = query.toLowerCase();

  let category: ProductCategory = 'skincare';
  let subcategory: Subcategory = 'Face Wash';

  if (/lipstick|foundation|concealer|mascara|blush|eyeliner|highlighter|palette|lip tint|kajal|primer/.test(text)) {
    category = 'makeup';
    if (/mascara/.test(text)) subcategory = 'Mascara';
    else if (/foundation/.test(text)) subcategory = 'Foundation';
    else if (/concealer/.test(text)) subcategory = 'Concealer';
    else if (/blush/.test(text)) subcategory = 'Blush';
    else if (/eyeliner/.test(text)) subcategory = 'Eyeliner';
    else if (/highlighter/.test(text)) subcategory = 'Highlighter';
    else if (/palette/.test(text)) subcategory = 'Makeup Palettes';
    else subcategory = 'Lipstick';
  } else if (/shampoo|conditioner|hair serum|hair oil|hair mask|hair growth|scalp/.test(text)) {
    category = 'haircare';
    subcategory = 'Haircare';
  } else if (/body wash|body lotion|perfume|fragrance|deodorant|mist|eau de parfum/.test(text)) {
    category = 'bodycare';
    subcategory = 'Body Care';
  } else {
    category = 'skincare';
    if (/sunscreen|spf/.test(text)) subcategory = 'Sunscreen';
    else if (/serum|niacinamide|mucin|retinol|vitamin c|salicylic/.test(text)) subcategory = 'Serums';
    else if (/cleanser|face wash/.test(text)) subcategory = 'Face Wash';
    else if (/moistur|cream|lotion/.test(text)) subcategory = 'Moisturiser';
    else if (/toner/.test(text)) subcategory = 'Toners';
    else if (/lip/.test(text)) subcategory = 'Lip Care';
    else subcategory = 'Face Wash';
  }

  const matchedBrand = KNOWN_BEAUTY_BRANDS.find((b) => text.includes(b.toLowerCase()));
  const sizeMatch = text.match(/\b(\d+(?:\.\d+)?\s*(?:ml|g|kg|l))\b/i);

  return {
    category,
    subcategory,
    brand: matchedBrand,
    modelTokens: text
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2),
    specs: {
      size: sizeMatch ? sizeMatch[1].trim() : undefined,
    },
  };
}
