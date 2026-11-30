/**
 * Dynamic Indian Retailer Registry & Public Product Metadata Extractor
 * Zero-paid-API architecture: identifies Indian merchants, filters out non-retailer
 * blogs/aggregators, and extracts legitimately public JSON-LD / OpenGraph product data.
 */

export interface DiscoveredRetailer {
  id: string;
  name: string;
  domain: string;
  categoryHint?: string;
}

export const NON_RETAILER_DOMAINS = new Set([
  'google.com', 'google.co.in', 'bing.com', 'yahoo.com', 'duckduckgo.com',
  'youtube.com', 'youtu.be', 'facebook.com', 'instagram.com', 'twitter.com', 'x.com',
  'pinterest.com', 'reddit.com', 'quora.com', 'wikipedia.org', 'linkedin.com',
  'gsmarena.com', '91mobiles.com', 'smartprix.com', 'gadgets360.com', 'mysmartprice.com',
  'pricehistoryapp.com', 'pricebefore.com', 'beebom.com', 'digit.in', 'indiatimes.com',
  'hindustantimes.com', 'ndtv.com', 'indianexpress.com', 'theverge.com', 'techradar.com',
  'tomshardware.com', 'notebookcheck.net', 'rtings.com', 'tomsguide.com', 'britannica.com',
  'answers.com', 'openai.com', 'fandom.com', 'medium.com', 'github.com',
]);

export const KNOWN_INDIAN_RETAILERS: Record<string, { id: string; name: string }> = {
  'amazon.in': { id: 'amazon', name: 'Amazon India' },
  'flipkart.com': { id: 'flipkart', name: 'Flipkart' },
  'croma.com': { id: 'croma', name: 'Croma' },
  'reliancedigital.in': { id: 'reliancedigital', name: 'Reliance Digital' },
  'vijaysales.com': { id: 'vijaysales', name: 'Vijay Sales' },
  'tatacliq.com': { id: 'tatacliq', name: 'Tata CLiQ' },
  'nykaa.com': { id: 'nykaa', name: 'Nykaa' },
  'tirabeauty.com': { id: 'tira', name: 'Tira Beauty' },
  'purplle.com': { id: 'purplle', name: 'Purplle' },
  'myntra.com': { id: 'myntra', name: 'Myntra' },
  'ajio.com': { id: 'ajio', name: 'Ajio' },
  'mdcomputers.in': { id: 'mdcomputers', name: 'MDComputers' },
  'primeabgb.com': { id: 'primeabgb', name: 'PrimeABGB' },
  'vedantcomputers.com': { id: 'vedantcomputers', name: 'Vedant Computers' },
  'elitehubs.com': { id: 'elitehubs', name: 'EliteHubs' },
  'clarioncomputers.in': { id: 'clarion', name: 'Clarion Computers' },
  'pcstudio.in': { id: 'pcstudio', name: 'PCStudio' },
  'samsung.com': { id: 'samsung-in', name: 'Samsung India' },
  'apple.com': { id: 'apple-in', name: 'Apple India' },
  'lenovo.com': { id: 'lenovo-in', name: 'Lenovo India' },
  'hp.com': { id: 'hp-in', name: 'HP India' },
  'dell.com': { id: 'dell-in', name: 'Dell India' },
  'nike.com': { id: 'nike-in', name: 'Nike India' },
  'adidas.co.in': { id: 'adidas-in', name: 'Adidas India' },
  'puma.com': { id: 'puma-in', name: 'Puma India' },
  'decathlon.in': { id: 'decathlon-in', name: 'Decathlon India' },
  'shoppersstop.com': { id: 'shoppersstop', name: 'Shoppers Stop' },
  'lifestylestores.com': { id: 'lifestyle', name: 'Lifestyle' },
  'jiomart.com': { id: 'jiomart', name: 'JioMart' },
  'meesho.com': { id: 'meesho', name: 'Meesho' },
  'snapdeal.com': { id: 'snapdeal', name: 'Snapdeal' },
  'firstcry.com': { id: 'firstcry', name: 'FirstCry' },
  'sephora.nnnow.com': { id: 'sephora', name: 'Sephora India' },
  'sephora.in': { id: 'sephora', name: 'Sephora India' },
  'boat-lifestyle.com': { id: 'boat', name: 'boAt' },
  'bajajmall.in': { id: 'bajajmall', name: 'Bajaj Mall' },
  'ikea.com': { id: 'ikea-in', name: 'IKEA India' },
  'pepperfry.com': { id: 'pepperfry', name: 'Pepperfry' },
  'urbanladder.com': { id: 'urbanladder', name: 'Urban Ladder' },
  'dotandkey.com': { id: 'dotandkey', name: 'Dot & Key' },
  'beminimalist.co': { id: 'minimalist', name: 'Minimalist' },
  'mamaearth.in': { id: 'mamaearth', name: 'Mamaearth' },
  'plumgoodness.com': { id: 'plum', name: 'Plum' },
};

export function extractDomain(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.pathname === '/' || parsed.pathname === '') return null;
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (!host || NON_RETAILER_DOMAINS.has(host)) return null;
    // Reject obvious subdomains of non-retailers
    for (const blocked of NON_RETAILER_DOMAINS) {
      if (host.endsWith(`.${blocked}`)) return null;
    }
    return host;
  } catch {
    return null;
  }
}

export function identifyRetailerFromUrl(rawUrl: string): DiscoveredRetailer | null {
  const domain = extractDomain(rawUrl);
  if (!domain) return null;

  for (const [knownDomain, meta] of Object.entries(KNOWN_INDIAN_RETAILERS)) {
    if (domain === knownDomain || domain.endsWith(`.${knownDomain}`)) {
      return { id: meta.id, name: meta.name, domain: knownDomain };
    }
  }

  // Dynamically register any other valid merchant domain
  const base = domain.split('.')[0] || domain;
  const formatted = base.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return {
    id: domain.replace(/[^a-z0-9]+/g, '-'),
    name: formatted,
    domain,
  };
}

/**
 * Match a Gemini groundingChunk against BOTH chunk.web.uri AND chunk.web.title
 * (since Google Search grounding returns vertexaisearch redirect URIs whose store domain/name is in title).
 */
export function matchChunkToRetailer(uri: string, title = ''): DiscoveredRetailer | null {
  const isVertexRedirect = uri.includes('vertexaisearch.cloud.google.com');
  if (!isVertexRedirect) {
    const byUri = identifyRetailerFromUrl(uri);
    if (byUri) return byUri;
  }

  const lowerTitle = title.toLowerCase();
  for (const [knownDomain, meta] of Object.entries(KNOWN_INDIAN_RETAILERS)) {
    if (
      lowerTitle.includes(knownDomain) ||
      lowerTitle.includes(meta.name.toLowerCase()) ||
      lowerTitle.includes(meta.id)
    ) {
      return { id: meta.id, name: meta.name, domain: knownDomain };
    }
  }
  return null;
}

/**
 * Follow/unwrap vertexaisearch.cloud.google.com/grounding-api-redirect/... Location headers
 * to recover the direct retailer product URL.
 */
export async function unwrapGroundingRedirect(rawUrl: string): Promise<string | null> {
  if (!rawUrl || !rawUrl.startsWith('http')) return null;
  if (!rawUrl.includes('vertexaisearch.cloud.google.com')) {
    return extractDomain(rawUrl) ? rawUrl : null;
  }

  for (const method of ['HEAD', 'GET'] as const) {
    try {
      const resp = await fetch(rawUrl, {
        method,
        redirect: 'manual',
        signal: AbortSignal.timeout(2500),
      });
      const loc = resp.headers.get('location');
      if (loc && loc.startsWith('https://') && extractDomain(loc)) {
        return loc;
      }
      if (method === 'HEAD' && resp.status !== 405) break;
    } catch {
      // Timeout or network error
    }
  }
  return null;
}

export function detectProductCategory(query: string): string {
  const text = query.toLowerCase();
  if (/iphone|galaxy s\d|galaxy z|oneplus|pixel \d|redmi|poco|iqoo|smartphone|5g/.test(text)) return 'smartphones';
  if (/laptop|macbook|thinkpad|ideapad|loq|rog|victus|pavilion|inspiron|zenbook/.test(text)) return 'laptops';
  if (/rtx\s*\d+|gtx\s*\d+|radeon|rx\s*\d+|ryzen|core i\d|motherboard|ssd|nvme|gpu|processor/.test(text)) return 'pc-components';
  if (/ps5|playstation|xbox|nintendo|switch|controller|dualsense/.test(text)) return 'gaming';
  if (/shoe|sneaker|air force|jordan|ultraboost|running shoe|footwear/.test(text)) return 'footwear';
  if (/watch|smartwatch|g-shock|apple watch/.test(text)) return 'watches';
  if (/shirt|jacket|hoodie|jeans|dress|kurta|t-shirt|apparel|fashion/.test(text)) return 'fashion';
  if (/fridge|refrigerator|washing machine|air conditioner|microwave|vacuum|purifier|tv/.test(text)) return 'home-appliances';
  if (/sunscreen|spf|cleanser|serum|moistur|toner|niacinamide|retinol|mucin|lipstick|mascara|foundation|concealer|lip|perfume|shampoo|cetaphil|dot & key|minimalist|nykaa/.test(text)) {
    return 'beauty';
  }
  if (/earbuds|airpods|headphone|speaker|tablet|ipad|monitor|camera/.test(text)) return 'electronics';
  return 'general';
}

export interface ExtractedPageProduct {
  title: string | null;
  price: number | null;
  mrp: number | null;
  imageUrl: string | null;
  inStock: boolean;
  brand: string | null;
  blocked: boolean;
  blockReason?: string;
}

/**
 * Check whether an HTML response is a CAPTCHA / anti-bot wall (never bypass).
 */
export function isBlockedResponse(status: number, html: string): { blocked: boolean; reason?: string } {
  if (status === 403 || status === 429 || status === 503) {
    return { blocked: true, reason: `HTTP ${status} access restriction` };
  }
  const lower = html.slice(0, 6000).toLowerCase();
  if (
    lower.includes('captcha') ||
    lower.includes('verify you are human') ||
    lower.includes('cf-browser-verification') ||
    lower.includes('access denied') ||
    lower.includes('robot check')
  ) {
    return { blocked: true, reason: 'Anti-bot / CAPTCHA gate' };
  }
  return { blocked: false };
}

/**
 * Extract legitimate public JSON-LD (schema.org/Product) and OpenGraph metadata from HTML.
 */
export function extractPublicProductMetadata(
  html: string,
  parsePriceFn: (val: unknown) => number | null
): ExtractedPageProduct {
  let title: string | null = null;
  let price: number | null = null;
  let mrp: number | null = null;
  let imageUrl: string | null = null;
  let inStock = true;
  let brand: string | null = null;

  // 1. Parse JSON-LD blocks
  const ldRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let ldMatch: RegExpExecArray | null;
  while ((ldMatch = ldRegex.exec(html)) !== null) {
    try {
      const raw = JSON.parse(ldMatch[1].trim());
      const nodes: any[] = Array.isArray(raw) ? raw : raw['@graph'] ? raw['@graph'] : [raw];
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        const type = String(node['@type'] || '').toLowerCase();
        if (!type.includes('product')) continue;

        if (!title && typeof node.name === 'string') title = node.name.trim();
        if (!brand) {
          brand = typeof node.brand === 'string' ? node.brand : node.brand?.name || null;
        }
        if (!imageUrl) {
          const img = Array.isArray(node.image) ? node.image[0] : node.image;
          imageUrl = typeof img === 'string' ? img : img?.url || null;
        }
        const offers = Array.isArray(node.offers) ? node.offers[0] : node.offers;
        if (offers && typeof offers === 'object') {
          const currency = String(offers.priceCurrency || 'INR').toUpperCase();
          if (currency === 'INR' || currency === 'RS') {
            const p = parsePriceFn(offers.price ?? offers.lowPrice);
            if (p && !price) price = p;
            const high = parsePriceFn(offers.highPrice);
            if (high && (!mrp || high > mrp)) mrp = high;
          }
          const avail = String(offers.availability || '').toLowerCase();
          if (avail.includes('outofstock') || avail.includes('soldout')) {
            inStock = false;
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD block
    }
  }

  // 2. OpenGraph / meta fallbacks
  const metaContent = (prop: string): string | null => {
    const r1 = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i');
    const r2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, 'i');
    return (html.match(r1)?.[1] || html.match(r2)?.[1] || null)?.trim() || null;
  };

  if (!title) title = metaContent('og:title');
  if (!imageUrl) imageUrl = metaContent('og:image');
  if (!price) {
    const ogPrice =
      metaContent('product:price:amount') ||
      metaContent('og:price:amount') ||
      metaContent('twitter:data1');
    const ogCurrency = (metaContent('product:price:currency') || 'INR').toUpperCase();
    if (ogPrice && (ogCurrency === 'INR' || ogCurrency === 'RS')) {
      price = parsePriceFn(ogPrice);
    }
  }
  if (!price) {
    const itemPropMatch = html.match(/itemprop=["']price["'][^>]+content=["']([^"']+)["']/i);
    if (itemPropMatch) price = parsePriceFn(itemPropMatch[1]);
  }
  if (!price) {
    const desc = metaContent('description') || metaContent('og:description') || '';
    const inrMatch = desc.match(/(?:₹|Rs\.?|INR)\s*([\d,]+(?:\.\d+)?)/i);
    if (inrMatch) price = parsePriceFn(inrMatch[1]);
  }

  return { title, price, mrp, imageUrl, inStock, brand, blocked: false };
}
