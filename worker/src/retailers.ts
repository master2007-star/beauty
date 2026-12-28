/**
 * Indian Beauty & Personal Care Retailer Registry + Public Product Metadata Extractor
 * Strictly scoped to Beauty, Skincare, Haircare, Makeup, Fragrance, and Personal Care.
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
  'nykaa.com': { id: 'nykaa', name: 'Nykaa' },
  'tirabeauty.com': { id: 'tira', name: 'Tira Beauty' },
  'purplle.com': { id: 'purplle', name: 'Purplle' },
  'myntra.com': { id: 'myntra', name: 'Myntra' },
  'amazon.in': { id: 'amazon', name: 'Amazon India' },
  'flipkart.com': { id: 'flipkart', name: 'Flipkart' },
  'blinkit.com': { id: 'blinkit', name: 'Blinkit' },
  'sephora.nnnow.com': { id: 'sephora', name: 'Sephora India' },
  'sephora.in': { id: 'sephora', name: 'Sephora India' },
  'dotandkey.com': { id: 'dotandkey', name: 'Dot & Key' },
  'beminimalist.co': { id: 'minimalist', name: 'Minimalist' },
  'mamaearth.in': { id: 'mamaearth', name: 'Mamaearth' },
  'plumgoodness.com': { id: 'plum', name: 'Plum' },
  'thedermaco.com': { id: 'dermaco', name: 'The Derma Co' },
  'aqualogica.in': { id: 'aqualogica', name: 'Aqualogica' },
  'fox-tale.in': { id: 'foxtale', name: 'Foxtale' },
  'foxtale.in': { id: 'foxtale', name: 'Foxtale' },
  'reequil.com': { id: 'reequil', name: "Re'equil" },
  'mywishcare.com': { id: 'wishcare', name: 'WishCare' },
  'buywow.in': { id: 'wow', name: 'WOW Skin Science' },
  'bellavitaorganic.com': { id: 'bellavita', name: 'Bella Vita' },
  'thedeconstruct.in': { id: 'deconstruct', name: 'Deconstruct' },
  'consciouschemist.com': { id: 'consciouschemist', name: 'Conscious Chemist' },
  'drsheths.com': { id: 'drsheths', name: "Dr. Sheth's" },
  'discoverpilgrim.com': { id: 'pilgrim', name: 'Pilgrim' },
  'swissbeauty.in': { id: 'swissbeauty', name: 'Swiss Beauty' },
  'letshyphen.com': { id: 'hyphen', name: 'Hyphen' },
  'simpleskincare.in': { id: 'simple', name: 'Simple' },
  'fixderma.com': { id: 'fixderma', name: 'Fixderma' },
  'innovist.com': { id: 'innovist', name: 'Bare Anatomy' },
  'chemistatplay.com': { id: 'chemistatplay', name: 'Chemist at Play' },
  'lovebeautyandplanet.in': { id: 'lovebeautyandplanet', name: 'Love Beauty & Planet' },
  'kamaayurveda.in': { id: 'kamaayurveda', name: 'Kama Ayurveda' },
  'forestessentialsindia.com': { id: 'forestessentials', name: 'Forest Essentials' },
  'cetaphil.in': { id: 'cetaphil', name: 'Cetaphil India' },
  '1mg.com': { id: '1mg', name: 'Tata 1mg' },
  'pharmeasy.in': { id: 'pharmeasy', name: 'PharmEasy' },
  'apollopharmacy.in': { id: 'apollo', name: 'Apollo Pharmacy' },
  'jiomart.com': { id: 'jiomart', name: 'JioMart' },
  'firstcry.com': { id: 'firstcry', name: 'FirstCry' },
};

export const UNSUPPORTED_BEAUTY_MESSAGE =
  'Only beauty, skincare, haircare, and makeup products are supported';

const NON_BEAUTY_PATTERN =
  /\b(iphone|samsung galaxy|galaxy s\d|galaxy z|oneplus|pixel \d|redmi|poco|iqoo|smartphone|mobile phone|5g phone|laptop|macbook|thinkpad|ideapad|loq|vivobook|zenbook|rtx\s*\d+|gtx\s*\d+|radeon|ryzen|core i[3579]|motherboard|graphics card|processor|ssd|nvme|ps5|playstation|xbox|nintendo|switch|refrigerator|fridge|washing machine|air conditioner|microwave|television|smart tv|sofa|mattress|car tire|tyre|dashcam|sneaker|running shoe|nike shoe|adidas shoe)\b/i;

export function isNonBeautyQuery(query: string): boolean {
  return NON_BEAUTY_PATTERN.test(query.trim());
}

export function extractDomain(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.pathname === '/' || parsed.pathname === '') return null;
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (!host || NON_RETAILER_DOMAINS.has(host)) return null;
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

const TRACKING_PARAMS = new Set(['srsltid', 'ref', 'tag', 'gclid', 'fbclid']);

export function stripTrackingParams(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const keys: string[] = [];
    parsed.searchParams.forEach((_value, key) => keys.push(key));
    for (const key of keys) {
      if (TRACKING_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith('utm_')) {
        parsed.searchParams.delete(key);
      }
    }
    return parsed.href;
  } catch {
    return rawUrl;
  }
}

export function isDirectBeautyProductUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    const path = parsed.pathname.toLowerCase();
    if (['q','k','search','query'].some(key => parsed.searchParams.has(key)) || /\/(search|collections|category|categories)(\/|$)/.test(path)) return false;
    const paths: Record<string, RegExp> = {
      'nykaa.com': /\/p\/\d+/, 'tirabeauty.com': /\/product\/[^/]+/,
      'amazon.in': /\/(dp|gp\/product)\/[a-z0-9]{10}(?:\/|$)/,
      'purplle.com': /\/product\/[^/]+/, 'myntra.com': /\/\d+\/buy(?:\/|$)/,
      'biddano.com': /^\/marketplace\/product\/[a-f0-9-]{36}\/?$/,
      '1mg.com': /^\/otc\/[^/]+-otc\d+\/?$/,
      'flipkart.com': /\/p\/itm[a-z0-9]+/,
    };
    const retailer = Object.keys(paths).find(domain => host === domain || host.endsWith('.' + domain));
    if (retailer) return paths[retailer].test(path);
    return /^\/products?\/[^/]+\/?$/.test(path);
  } catch { return false; }
}

/**
 * Follow/unwrap vertexaisearch.cloud.google.com/grounding-api-redirect/... Location headers
 * using GET (up to 3 hops, canceling response body immediately) and strip tracking params.
 */
export async function unwrapGroundingRedirect(rawUrl: string): Promise<string | null> {
  if (!rawUrl || !rawUrl.startsWith('http')) return null;
  if (!rawUrl.includes('vertexaisearch.cloud.google.com')) {
    return extractDomain(rawUrl) ? stripTrackingParams(rawUrl) : null;
  }

  let currentUrl = rawUrl;
  for (let hop = 0; hop < 3; hop++) {
    try {
      const resp = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(2500),
      });
      const loc = resp.headers.get('location');
      void resp.body?.cancel().catch(() => {});
      if (!loc) break;

      const resolved = loc.startsWith('http') ? loc : new URL(loc, currentUrl).href;
      if (!resolved.includes('vertexaisearch.cloud.google.com')) {
        return extractDomain(resolved) ? stripTrackingParams(resolved) : null;
      }
      currentUrl = resolved;
    } catch {
      break;
    }
  }
  return null;
}

export function detectProductCategory(query: string): string {
  const text = query.toLowerCase();
  if (/lipstick|foundation|concealer|mascara|blush|eyeliner|highlighter|palette|lip tint|kajal|primer/.test(text)) {
    return 'makeup';
  }
  if (/shampoo|conditioner|hair serum|hair oil|hair mask|hair growth|scalp/.test(text)) {
    return 'haircare';
  }
  if (/perfume|fragrance|eau de parfum|edt|edp|mist|cologne|deodorant/.test(text)) {
    return 'fragrance';
  }
  if (/body wash|body lotion|scrub|hand cream|body butter/.test(text)) {
    return 'bodycare';
  }
  if (/sunscreen|spf|cleanser|serum|moistur|toner|niacinamide|retinol|mucin|lip balm|lip mask|face wash/.test(text)) {
    return 'skincare';
  }
  return 'beauty';
}

export interface ExtractedPageProduct {
  title: string | null;
  price: number | null;
  mrp: number | null;
  imageUrl: string | null;
  inStock: boolean;
  stockKnown: boolean;
  brand: string | null;
  size: string | null;
  blocked: boolean;
  blockReason?: string;
}

export function isBlockedResponse(status: number, html: string): { blocked: boolean; reason?: string } {
  if (status === 401 || status === 403 || status === 429) {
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

export async function fetchRetailer(url: string, init: RequestInit = {}, onRestricted?: (reason: string) => void): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(3500) });
    } catch (error) {
      if (attempt === 0) continue;
      throw error;
    }
    const block = isBlockedResponse(response.status, response.status >= 500 ? await response.clone().text() : '');
    if (block.blocked) onRestricted?.(block.reason || 'Access restricted');
    if (block.blocked || response.status < 500 || attempt === 1 || response.headers.has('retry-after')) return response;
    await response.body?.cancel();
  }
}

export function extractPublicProductMetadata(
  html: string,
  parsePriceFn: (val: unknown) => number | null
): ExtractedPageProduct {
  let title: string | null = null;
  let price: number | null = null;
  let mrp: number | null = null;
  let imageUrl: string | null = null;
  let inStock = false;
  let stockKnown = false;
  let brand: string | null = null;
  let size: string | null = null;
  const extractSize = (value: unknown): string | null => {
    const match = String(value || '').match(/\b(\d+(?:\.\d+)?)\s*(ml|g|gm|grams?)\b/i);
    if (!match) return null;
    return `${match[1]} ${match[2].toLowerCase().startsWith('g') ? 'g' : 'ml'}`;
  };

  const ldRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let foundProduct = false;
  let ldMatch: RegExpExecArray | null;
  while ((ldMatch = ldRegex.exec(html)) !== null) {
    try {
      const raw = JSON.parse(ldMatch[1].trim());
      const nodes: any[] = Array.isArray(raw) ? raw : raw['@graph'] ? raw['@graph'] : [raw];
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        const type = String(node['@type'] || '').toLowerCase();
        if (type !== 'product' || foundProduct) continue;
        foundProduct = true;

        if (!title && typeof node.name === 'string') title = node.name.trim();
        if (!size) size = extractSize(node.name) || extractSize(node.description) || extractSize(node.weight?.value || node.weight) || extractSize(node.size);
        if (!brand) {
          brand = typeof node.brand === 'string' ? node.brand : node.brand?.name || null;
        }
        if (!imageUrl) {
          const img = Array.isArray(node.image) ? node.image[0] : node.image;
          imageUrl = typeof img === 'string' ? img : img?.url || null;
        }
        const offers = Array.isArray(node.offers) ? (node.offers.length === 1 ? node.offers[0] : null) : node.offers;
        if (offers && typeof offers === 'object') {
          const currency = String(offers.priceCurrency || 'INR').toUpperCase();
          if (currency === 'INR' || currency === 'RS') {
            const p = parsePriceFn(offers.price);
            if (p && !price) price = p;
            // Aggregate highPrice describes other offers, not the product's MRP.
          }
          const avail = String(offers.availability || '').toLowerCase().trim();
          if ((currency === 'INR' || currency === 'RS') && /(?:^|\/)(instock|limitedavailability|outofstock|soldout)$/.test(avail)) {
            stockKnown = true;
            inStock = avail.endsWith('instock') || avail.endsWith('limitedavailability');
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD block
    }
  }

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
  const visibleText = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/gi, ' ').replace(/\s+/g, ' ');
  const labelled = (label: RegExp) => parsePriceFn(visibleText.match(label)?.[1]);
  mrp = labelled(/(?:m\.?r\.?p\.?|original price|list price)\s*:?\s*(?:₹|Rs\.?|INR)\s*([\d,.]+)/i);
  price ??= labelled(/(?:selling price|offer price|special price|now)\s*:?\s*(?:₹|Rs\.?|INR)\s*([\d,.]+)/i);
  if (!size) {
    size = extractSize(title)
      || extractSize(metaContent('description'))
      || extractSize(metaContent('og:description'))
      || extractSize(html.match(/(?:net\s*(?:quantity|weight|content)|pack\s*size|size|weight)[^<]{0,80}?(\d+(?:\.\d+)?\s*(?:ml|g|gm|grams?))/i)?.[1]);
  }

  return { title, price, mrp, imageUrl, inStock, stockKnown, brand, size, blocked: false };
}

