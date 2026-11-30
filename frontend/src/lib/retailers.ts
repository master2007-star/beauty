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
  // Multi-category
  {
    id: 'amazon',
    name: 'Amazon India',
    domain: 'amazon.in',
    aliases: ['amazon india', 'amazon.in', 'amazon'],
    categories: ['skincare', 'makeup', 'haircare', 'bodycare', 'smartphones', 'laptops', 'pc-components', 'gaming', 'electronics', 'fashion', 'footwear', 'watches', 'home-appliances', 'furniture', 'automotive', 'general'],
    searchUrlTemplate: (q) => `https://www.amazon.in/s?k=${encodeURIComponent(q)}`,
    accentColor: '#FF9900',
    isSeeded: true,
  },
  {
    id: 'flipkart',
    name: 'Flipkart',
    domain: 'flipkart.com',
    aliases: ['flipkart', 'flipkart.com'],
    categories: ['smartphones', 'laptops', 'pc-components', 'gaming', 'electronics', 'fashion', 'footwear', 'watches', 'home-appliances', 'furniture', 'skincare', 'makeup', 'general'],
    searchUrlTemplate: (q) => `https://www.flipkart.com/search?q=${encodeURIComponent(q)}`,
    accentColor: '#2874F0',
    isSeeded: true,
  },
  {
    id: 'tatacliq',
    name: 'Tata CLiQ',
    domain: 'tatacliq.com',
    aliases: ['tata cliq', 'tatacliq', 'tatacliq luxury'],
    categories: ['smartphones', 'laptops', 'electronics', 'fashion', 'footwear', 'watches', 'home-appliances', 'skincare', 'makeup'],
    searchUrlTemplate: (q) => `https://www.tatacliq.com/search/?searchCategory=all&text=${encodeURIComponent(q)}`,
    accentColor: '#DA1C5C',
    isSeeded: true,
  },
  // Electronics & Appliances
  {
    id: 'croma',
    name: 'Croma',
    domain: 'croma.com',
    aliases: ['croma', 'croma.com'],
    categories: ['smartphones', 'laptops', 'pc-components', 'gaming', 'electronics', 'home-appliances'],
    searchUrlTemplate: (q) => `https://www.croma.com/searchB?q=${encodeURIComponent(q)}%3Arelevance`,
    accentColor: '#00B5B5',
    isSeeded: true,
  },
  {
    id: 'reliancedigital',
    name: 'Reliance Digital',
    domain: 'reliancedigital.in',
    aliases: ['reliance digital', 'reliancedigital'],
    categories: ['smartphones', 'laptops', 'gaming', 'electronics', 'home-appliances'],
    searchUrlTemplate: (q) => `https://www.reliancedigital.in/search?q=${encodeURIComponent(q)}:relevance`,
    accentColor: '#E42529',
    isSeeded: true,
  },
  {
    id: 'vijaysales',
    name: 'Vijay Sales',
    domain: 'vijaysales.com',
    aliases: ['vijay sales', 'vijaysales'],
    categories: ['smartphones', 'laptops', 'electronics', 'home-appliances'],
    searchUrlTemplate: (q) => `https://www.vijaysales.com/search/${encodeURIComponent(q)}`,
    accentColor: '#D62828',
    isSeeded: true,
  },
  // Computers & PC Components
  {
    id: 'mdcomputers',
    name: 'MDComputers',
    domain: 'mdcomputers.in',
    aliases: ['mdcomputers', 'md computers'],
    categories: ['laptops', 'pc-components', 'gaming', 'electronics'],
    searchUrlTemplate: (q) => `https://mdcomputers.in/index.php?route=product/search&search=${encodeURIComponent(q)}`,
    accentColor: '#E63946',
    isSeeded: true,
  },
  {
    id: 'primeabgb',
    name: 'PrimeABGB',
    domain: 'primeabgb.com',
    aliases: ['primeabgb', 'prime abgb'],
    categories: ['pc-components', 'laptops', 'gaming'],
    searchUrlTemplate: (q) => `https://www.primeabgb.com/?s=${encodeURIComponent(q)}&post_type=product`,
    accentColor: '#1D3557',
    isSeeded: true,
  },
  {
    id: 'vedantcomputers',
    name: 'Vedant Computers',
    domain: 'vedantcomputers.com',
    aliases: ['vedant computers', 'vedantcomputers'],
    categories: ['pc-components', 'laptops', 'gaming'],
    searchUrlTemplate: (q) => `https://www.vedantcomputers.com/index.php?route=product/search&search=${encodeURIComponent(q)}`,
    accentColor: '#2A9D8F',
    isSeeded: true,
  },
  {
    id: 'elitehubs',
    name: 'EliteHubs',
    domain: 'elitehubs.com',
    aliases: ['elitehubs', 'elite hubs'],
    categories: ['pc-components', 'gaming', 'laptops'],
    searchUrlTemplate: (q) => `https://elitehubs.com/search?q=${encodeURIComponent(q)}`,
    accentColor: '#7C3AED',
    isSeeded: true,
  },
  // Beauty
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
    name: 'Tira',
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
  // Fashion & Footwear
  {
    id: 'myntra',
    name: 'Myntra',
    domain: 'myntra.com',
    aliases: ['myntra', 'myntra.com'],
    categories: ['fashion', 'footwear', 'watches', 'skincare', 'makeup', 'haircare', 'bodycare'],
    searchUrlTemplate: (q) => `https://www.myntra.com/${encodeURIComponent(q.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''))}`,
    accentColor: '#EE5F73',
    isSeeded: true,
  },
  {
    id: 'ajio',
    name: 'Ajio',
    domain: 'ajio.com',
    aliases: ['ajio', 'ajio.com'],
    categories: ['fashion', 'footwear', 'watches'],
    searchUrlTemplate: (q) => `https://www.ajio.com/search/?text=${encodeURIComponent(q)}`,
    accentColor: '#2C4152',
    isSeeded: true,
  },
  // Official Brand Stores
  {
    id: 'samsung-in',
    name: 'Samsung India',
    domain: 'samsung.com',
    aliases: ['samsung india', 'samsung'],
    categories: ['smartphones', 'laptops', 'electronics', 'home-appliances'],
    searchUrlTemplate: (q) => `https://www.samsung.com/in/search/?searchvalue=${encodeURIComponent(q)}`,
    accentColor: '#1428A0',
    isSeeded: true,
  },
  {
    id: 'apple-in',
    name: 'Apple India',
    domain: 'apple.com',
    aliases: ['apple india', 'apple'],
    categories: ['smartphones', 'laptops', 'watches', 'electronics'],
    searchUrlTemplate: (q) => `https://www.apple.com/in/search/${encodeURIComponent(q)}`,
    accentColor: '#1D1D1F',
    isSeeded: true,
  },
  {
    id: 'nike-in',
    name: 'Nike India',
    domain: 'nike.com',
    aliases: ['nike india', 'nike'],
    categories: ['footwear', 'fashion'],
    searchUrlTemplate: (q) => `https://www.nike.com/in/w?q=${encodeURIComponent(q)}`,
    accentColor: '#111111',
    isSeeded: true,
  },
];

// Runtime dynamic registry keyed by canonical root domain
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

/**
 * Register a dynamically discovered Indian retailer domain without hardcoding it in the UI.
 */
export function registerDiscoveredRetailer(
  urlOrDomain: string,
  displayName?: string,
  category: ProductCategory = 'general'
): RetailerRegistryEntry | null {
  const domain = extractCanonicalDomain(urlOrDomain);
  if (!domain) return null;

  const existing = findRetailerByDomainOrName(domain) || (displayName ? findRetailerByDomainOrName(displayName) : undefined);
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
  return matched.length > 0 ? matched : all.slice(0, 8);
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
    storage?: string;
    ram?: string;
    gpu?: string;
    processor?: string;
    size?: string;
  };
}

const KNOWN_BRANDS = [
  'Samsung', 'Apple', 'OnePlus', 'Xiaomi', 'Redmi', 'Realme', 'Vivo', 'Oppo', 'Nothing', 'Google', 'Motorola',
  'Lenovo', 'Asus', 'HP', 'Dell', 'Acer', 'MSI', 'Gigabyte', 'AMD', 'Intel', 'Nvidia', 'Sony', 'Nintendo',
  'Nike', 'Adidas', 'Puma', 'Reebok', 'New Balance', 'Asics', 'Skechers', 'Casio', 'Titan', 'Fossil',
  'Dot & Key', 'Minimalist', 'Cetaphil', 'CeraVe', 'La Roche-Posay', 'Laneige', 'COSRX', 'Maybelline',
  'L\'Oreal', 'MAC', 'Rare Beauty', 'Plum', 'Lakme', 'Biotique', 'Bioderma', 'Neutrogena', 'Nivea',
];

export function detectQueryIntent(query: string): DetectedQueryIntent {
  const text = query.toLowerCase();

  let category: ProductCategory = 'general';
  let subcategory: Subcategory = 'Consumer Goods';

  if (/iphone|galaxy s\d|galaxy z|oneplus|pixel \d|redmi|poco|iqoo|smartphone|5g phone/.test(text)) {
    category = 'smartphones';
    subcategory = 'Smartphones';
  } else if (/laptop|macbook|thinkpad|ideapad|loq|rog|victus|pavilion|inspiron|zenbook|vivobook/.test(text)) {
    category = 'laptops';
    subcategory = 'Laptops';
  } else if (/rtx\s*\d+|gtx\s*\d+|radeon|rx\s*\d+|ryzen|core i\d|motherboard|ssd|nvme|ram|psu|gpu|processor/.test(text)) {
    category = 'pc-components';
    subcategory = /rtx|gtx|rx\s*\d+|gpu|graphics/.test(text) ? 'Graphics Cards' : /ryzen|core i\d|processor/.test(text) ? 'Processors' : 'PC Components';
  } else if (/ps5|playstation|xbox|nintendo|switch|controller|gaming chair|dualshock|dualsense/.test(text)) {
    category = 'gaming';
    subcategory = /ps5|playstation|xbox|switch/.test(text) ? 'Gaming Consoles' : 'Gaming Accessories';
  } else if (/shoe|sneaker|air force|jordan|ultraboost|running shoe|footwear|loafer|boot/.test(text)) {
    category = 'footwear';
    subcategory = 'Footwear';
  } else if (/watch|smartwatch|g-shock|chronograph|apple watch/.test(text)) {
    category = 'watches';
    subcategory = 'Watches';
  } else if (/shirt|jacket|hoodie|jeans|dress|kurta|t-shirt|apparel|fashion/.test(text)) {
    category = 'fashion';
    subcategory = 'Apparel';
  } else if (/fridge|refrigerator|washing machine|air conditioner|\bac\b|microwave|vacuum|purifier|tv|television/.test(text)) {
    category = 'home-appliances';
    subcategory = 'Home Appliances';
  } else if (/sunscreen|spf|cleanser|serum|moistur|toner|niacinamide|retinol|mucin|lip balm|lip mask|cetaphil|cerave|dot & key|minimalist/.test(text)) {
    category = 'skincare';
    if (/sunscreen|spf/.test(text)) subcategory = 'Sunscreen';
    else if (/serum|niacinamide|mucin|retinol/.test(text)) subcategory = 'Serums';
    else if (/cleanser|face wash/.test(text)) subcategory = 'Face Wash';
    else if (/moistur|cream|lotion/.test(text)) subcategory = 'Moisturiser';
    else if (/lip/.test(text)) subcategory = 'Lip Care';
    else subcategory = 'Face Wash';
  } else if (/lipstick|foundation|concealer|mascara|blush|eyeliner|highlighter|palette|lip tint/.test(text)) {
    category = 'makeup';
    if (/mascara/.test(text)) subcategory = 'Mascara';
    else if (/foundation/.test(text)) subcategory = 'Foundation';
    else if (/concealer/.test(text)) subcategory = 'Concealer';
    else if (/blush/.test(text)) subcategory = 'Blush';
    else subcategory = 'Lipstick';
  } else if (/shampoo|conditioner|hair serum|hair oil/.test(text)) {
    category = 'haircare';
    subcategory = 'Haircare';
  } else if (/body wash|body lotion|perfume|fragrance|deodorant/.test(text)) {
    category = 'bodycare';
    subcategory = 'Body Care';
  } else if (/earbuds|airpods|headphone|speaker|tablet|ipad|monitor|camera/.test(text)) {
    category = 'electronics';
    subcategory = 'Audio & Wearables';
  }

  const matchedBrand = KNOWN_BRANDS.find((b) => text.includes(b.toLowerCase()));
  const storageMatch = text.match(/\b(\d+\s*(?:gb|tb))\b/i);
  const gpuMatch = text.match(/\b((?:rtx|gtx|rx)\s*\d{3,4}(?:\s*ti|\s*super)?)\b/i);
  const procMatch = text.match(/\b((?:core\s*)?i[3579](?:-\d{4,5}[a-z]*)?|ryzen\s*[3579](?:\s*\d{4}[a-z]*)?|m[1-4](?:\s*(?:pro|max|ultra))?)\b/i);
  const sizeMatch = text.match(/\b(\d+(?:\.\d+)?\s*(?:ml|g|kg|l|uk\s*\d+))\b/i);

  return {
    category,
    subcategory,
    brand: matchedBrand,
    modelTokens: text.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((t) => t.length >= 2),
    specs: {
      storage: storageMatch ? storageMatch[1].replace(/\s+/g, '').toUpperCase() : undefined,
      gpu: gpuMatch ? gpuMatch[1].replace(/\s+/g, ' ').toUpperCase() : undefined,
      processor: procMatch ? procMatch[1].trim() : undefined,
      size: sizeMatch ? sizeMatch[1].trim() : undefined,
    },
  };
}
