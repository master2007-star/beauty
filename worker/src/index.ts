import { identifyRetailer, isIndianMarketListing, isProductListingUrl, inferIndianProductCategory, incompatibleHardware } from './retailers.ts';
/**
 * PriceWise India - Universal Shopping Discovery & Live Price Comparison API
 *
 * Provides GET /compare?q=<query> with CORS enabled.
 * Concurrently queries live product matches and INR (₹) prices across:
 * - Tira Beauty (Reliance Beauty Luxe)
 * - Nykaa (Beauty & Cosmetics)
 * - Amazon India (Beauty Store)
 * - Purplle (Budget & K-Beauty)
 * - Myntra (Fashion & Beauty)
 *
 * Combines retailer APIs, robots-permitted product-page data, indexed discovery and a clearly marked cached snapshot.
 * Returns normalized, lowest-price-first JSON.
 */

export interface RetailerCompareResult {
  retailer: string;
  title: string;
  brand?: string;
  productTitle?: string; // backwards compatibility alias
  imageUrl: string | null;
  price: number;
  mrp: number | null;
  discountPercent: number;
  inStock: boolean;
  url: string;
  productUrl?: string; // backwards compatibility alias
  source: 'live' | 'snapshot' | 'discovery';
  availabilityStatus?: 'in_stock' | 'out_of_stock' | 'unknown';
  updatedAt: string;
}

export interface CompareApiResponse {
  query: string;
  updatedAt: string;
  bestPrice: number | null;
  highestPrice: number | null;
  savings: number;
  results: RetailerCompareResult[];
}

interface RetailerLink {
  retailer: string;
  url: string;
  source: 'retailer_api' | 'web_discovery' | 'snapshot' | 'live';
  price?: number | null;
  mrp?: number | null;
  inStock?: boolean;
  availabilityStatus?: 'in_stock' | 'out_of_stock' | 'unknown';
  updatedAt?: string;
}

export interface SearchProduct {
  id: string;
  title: string;
  brand: string;
  category: string;
  imageUrl: string | null;
  lowestPrice: number | null;
  mrp: number | null;
  discountPercent: number;
  availableStores: string[];
  productUrl: string | null;
  retailerLinks: RetailerLink[];
  source: 'live' | 'snapshot' | 'discovery';
  offers?: RetailerCompareResult[];
}

export function availabilityFromFlags(...values: unknown[]): 'in_stock' | 'out_of_stock' | 'unknown' {
  for (const value of values) {
    if (typeof value === 'boolean') return value ? 'in_stock' : 'out_of_stock';
    if (value === 1) return 'in_stock';
    if (value === 0) return 'out_of_stock';
    if (typeof value === 'string') {
      const normalized = value.toLowerCase().replace(/[\s_-]+/g, '');
      if (/^(true|1|instock|available|readytoship)$/.test(normalized)) return 'in_stock';
      if (/^(false|0|outofstock|soldout|unavailable|discontinued)$/.test(normalized)) return 'out_of_stock';
    }
  }
  return 'unknown';
}

export function availabilityFromText(text: string): 'in_stock' | 'out_of_stock' | 'unknown' {
  if (/\b(out of stock|sold out|currently unavailable|not available|discontinued)\b/i.test(text)) return 'out_of_stock';
  if (/\b(in stock|available now|available to buy|ready to ship)\b/i.test(text)) return 'in_stock';
  return 'unknown';
}

function getRetailerFromUrl(value: string): string | null {
  return identifyRetailer(value)?.name || null;
}

export function robotsAllowsPath(robotsText: string, pathname: string, userAgent = 'PriceWiseBot'): boolean {
  type Rule = { type: 'allow' | 'disallow'; value: string };
  type Group = { agents: string[]; rules: Rule[] };
  const groups: Group[] = [];
  let current: Group | null = null;

  for (const rawLine of robotsText.split(/\r?\n/)) {
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;
    const separator = line.indexOf(':');
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (key === 'user-agent') {
      if (!current || current.rules.length > 0) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      continue;
    }
    if ((key === 'allow' || key === 'disallow') && current && value) {
      current.rules.push({ type: key, value });
    }
  }

  const normalizedAgent = userAgent.toLowerCase();
  const exactGroups = groups.filter((group) => group.agents.some((agent) =>
    agent !== '*' && normalizedAgent.includes(agent)
  ));
  const selectedGroups = exactGroups.length
    ? exactGroups
    : groups.filter((group) => group.agents.includes('*'));
  const rules = selectedGroups.flatMap((group) => group.rules);
  if (!rules.length) return true;

  const matching = rules.flatMap((rule) => {
    let pattern = rule.value;
    const anchoredEnd = pattern.endsWith('$');
    if (anchoredEnd) pattern = pattern.slice(0, -1);
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    const regex = new RegExp('^' + escaped + (anchoredEnd ? '$' : ''));
    return regex.test(pathname) ? [{ ...rule, specificity: rule.value.replace(/[\*$]/g, '').length }] : [];
  }).sort((a, b) => b.specificity - a.specificity);

  if (!matching.length) return true;
  const longestSpecificity = matching[0].specificity;
  const equallySpecific = matching.filter((rule) => rule.specificity === longestSpecificity);
  return equallySpecific.some((rule) => rule.type === 'allow');
}

async function isAllowedByRobots(url: string): Promise<boolean> {
  try {
    const target = new URL(url);
    const response = await fetch(`${target.origin}/robots.txt`, {
      headers: { 'User-Agent': 'PriceWiseBot/1.0 (+https://github.com/master2007-star/beauty)' },
      signal: AbortSignal.timeout(2500),
      cf: { cacheTtl: 3600, cacheEverything: true },
    } as any);
    if (response.status === 404) return true;
    if (!response.ok) return false;
    return robotsAllowsPath(await response.text(), target.pathname + target.search);
  } catch {
    return false;
  }
}

async function scrapePublicProductPage(url: string, query: string, retailer: string): Promise<{
  title: string; brand: string; price: number; mrp: number | null; inStock: boolean;
  availabilityStatus: 'in_stock' | 'out_of_stock' | 'unknown'; imageUrl: string | null; url: string; retailer: string;
} | null> {
  if (!url.startsWith('https://') || !(await isAllowedByRobots(url))) return null;
  try {
    const response = await fetch(url, {
      headers: { ...COMMON_BROWSER_HEADERS, Accept: 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(5500),
      redirect: 'follow',
    });
    if (!response.ok || response.status === 403 || response.status === 429) return null;
    const finalUrl = response.url;
    const finalRetailer = getRetailerFromUrl(finalUrl);
    if (!finalRetailer || finalRetailer.toLowerCase() !== retailer.toLowerCase()) return null;
    const html = await response.text();
    if (!isIndianMarketListing(finalUrl, html.slice(0, 16000)) || !isProductListingUrl(finalUrl)) return null;
    const scripts = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
    const nodes: any[] = [];
    for (const script of scripts.slice(0, 12)) {
      try {
        const parsed = JSON.parse(script[1].trim());
        const collect = (value: any) => {
          if (Array.isArray(value)) value.forEach(collect);
          else if (value && typeof value === 'object') {
            nodes.push(value);
            if (value['@graph']) collect(value['@graph']);
            if (value.itemListElement) collect(value.itemListElement);
          }
        };
        collect(parsed);
      } catch {
        // Invalid JSON-LD is ignored; do not infer a price from page text.
      }
    }
    const products = nodes.filter((node) => {
      const type = node['@type'];
      return (Array.isArray(type) ? type : [type]).some((value) => String(value).toLowerCase() === 'product');
    });
    for (const product of products) {
      const title = String(product.name || '').trim();
      if (!hasRelevantQueryMatch(title, normalizeProductText(query).split(' ').filter((part) => part.length > 1), 0.45)) continue;
      const brandValue = product.brand?.name || product.brand || '';
      const brand = typeof brandValue === 'string' ? brandValue : '';
      const rawOffers = product.offers || [];
      const offers = Array.isArray(rawOffers) ? rawOffers : [rawOffers];
      for (const offer of offers) {
        if (!offer || typeof offer !== 'object') continue;
        const currency = String(offer.priceCurrency || product.priceCurrency || '').toUpperCase();
        const price = currency === 'INR' ? parsePrice(offer.price ?? offer.lowPrice) : null;
        if (!price) continue;
        const availabilityStatus = availabilityFromFlags(offer.availability?.toString().toLowerCase().includes('instock') ? true : offer.availability?.toString().toLowerCase().includes('outofstock') ? false : null);
        const inStock = availabilityStatus === 'in_stock';
        const mrp = parsePrice(offer.highPrice || offer.listPrice);
        const imageValue = Array.isArray(product.image) ? product.image[0] : product.image;
        const imageUrl = typeof imageValue === 'string' ? imageValue : imageValue?.url || null;
        return {
          title, brand, price, mrp: mrp && mrp > price ? mrp : null,
          inStock, availabilityStatus, imageUrl, url: finalUrl, retailer: finalRetailer,
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

function hasRelevantQueryMatch(title: string, queryTokens: string[], threshold = 0.35): boolean {
  if (!title.trim()) return false;
  if (!queryTokens.length) return true;
  const normalized = normalizeProductText(title);
  const matched = queryTokens.filter((token) => normalized.includes(token)).length;
  return matched / queryTokens.length >= threshold;
}

export async function getSearchProducts(query: string): Promise<SearchProduct[]> {
  const catalogUrl = 'https://raw.githubusercontent.com/master2007-star/beauty/main/frontend/public/data/live-prices.json';
  const products = new Map<string, SearchProduct>();
  const tokens = normalizeProductText(query).split(' ').filter((token) => token.length > 1);

  // Curated snapshot: retain each retailer's own product destination, not just the lowest offer URL.
  try {
    const response = await fetch(catalogUrl, { signal: AbortSignal.timeout(4500), cf: { cacheTtl: 600, cacheEverything: true } } as any);
    if (response.ok) {
      const snapshot = (await response.json()) as any;
      const items = Object.values(snapshot.products || {}) as any[];
      for (const item of items) {
        const title = String(item.productName || '').trim();
        const brand = String(item.brand || '').trim();
        if (!hasRelevantQueryMatch(`${brand} ${title}`, tokens, 0.4)) continue;
        const offers = Array.isArray(item.offers) ? item.offers : [];
        const priced = offers.filter((offer: any) => ['live', 'verified_live', 'cached'].includes(String(offer.sourceType || '')) && offer.inStock === true && parsePrice(offer.price));
        const prices = priced.map((offer: any) => parsePrice(offer.price) as number);
        const lowestPrice = prices.length ? Math.min(...prices) : null;
        const mrp = offers.map((offer: any) => parsePrice(offer.originalPrice)).filter(Boolean).sort((a: number, b: number) => b - a)[0] || null;
        const links: RetailerLink[] = offers.flatMap((offer: any) => {
          const url = String(offer.resolvedUrl || offer.purchaseUrl || '');
          const retailer = String(offer.storeName || offer.storeId || getRetailerFromUrl(url) || '');
          const trustedPriceSource = ['live', 'verified_live', 'cached'].includes(String(offer.sourceType || ''));
          const price = trustedPriceSource ? parsePrice(offer.price) : null;
          const availabilityStatus = trustedPriceSource ? availabilityFromFlags(offer.inStock) : 'unknown';
          return url.startsWith('https://') && retailer ? [{ retailer, url, source: 'snapshot' as const, price, mrp: trustedPriceSource ? parsePrice(offer.originalPrice) : null, inStock: availabilityStatus === 'in_stock', availabilityStatus, updatedAt: offer.lastUpdated || offer.lastChecked || snapshot.updatedAt }] : [];
        });
        const lowestOffer = priced.find((offer: any) => parsePrice(offer.price) === lowestPrice);
        const id = String(item.productId || item.id || title).toLowerCase().replace(/[^a-z0-9]+/g, '-');
        products.set(id, {
          id, title, brand, category: String(item.category || 'general'),
          imageUrl: item.imageUrl || item.image || null, lowestPrice, mrp,
          discountPercent: mrp && lowestPrice && mrp > lowestPrice ? Math.round((mrp - lowestPrice) / mrp * 100) : 0,
          availableStores: [...new Set(links.map((link) => link.retailer))],
          productUrl: lowestOffer?.resolvedUrl || lowestOffer?.purchaseUrl || null,
          retailerLinks: links,
          offers: links.flatMap((link) => link.price && link.price > 0 ? [{
            retailer: link.retailer, title: brand ? `${brand} ${title}` : title, imageUrl: item.imageUrl || item.image || null,
            price: link.price, mrp: link.mrp || null,
            discountPercent: link.mrp && link.mrp > link.price ? Math.round((link.mrp - link.price) / link.mrp * 100) : 0,
            inStock: link.inStock === true, availabilityStatus: link.availabilityStatus || 'unknown',
            url: link.url, productUrl: link.url, source: 'snapshot' as const, updatedAt: link.updatedAt || 'Unknown',
          }] : []),
          source: 'snapshot',
        });
      }
    }
  } catch {
    // The public snapshot is optional; broad discovery still runs below.
  }

  // Public retailer search APIs: API product data is live only when a positive price is supplied.
  if (query) {
    const tiraSearchUrl = `https://www.tirabeauty.com/ext/search/application/api/v1.0/products?q=${encodeURIComponent(query)}&page_size=24`;
    const nykaaSearchUrl = `https://www.nykaa.com/app-api/index.php/products/search?q=${encodeURIComponent(query)}&page=1`;
    const purplleSearchUrl = `https://www.purplle.com/api/v1/search?query=${encodeURIComponent(query)}`;
    const [tiraAllowed, nykaaAllowed, purplleAllowed, snippets] = await Promise.all([
      isAllowedByRobots(tiraSearchUrl),
      isAllowedByRobots(nykaaSearchUrl),
      isAllowedByRobots(purplleSearchUrl),
      fetchWebSnippets(`${query} buy online India`).catch(() => []),
    ]);
    const [tira, nykaa, purplle] = await Promise.all([
      tiraAllowed ? fetch(tiraSearchUrl, { headers: { ...COMMON_BROWSER_HEADERS, Accept: 'application/json', Origin: 'https://www.tirabeauty.com', Referer: 'https://www.tirabeauty.com/' }, signal: AbortSignal.timeout(4500) }).then((r) => r.ok ? r.json() as Promise<any> : null).catch(() => null) : Promise.resolve(null),
      nykaaAllowed ? fetch(nykaaSearchUrl, { headers: { ...COMMON_BROWSER_HEADERS, Origin: 'https://www.nykaa.com', Referer: 'https://www.nykaa.com/' }, signal: AbortSignal.timeout(4500) }).then((r) => r.ok ? r.json() as Promise<any> : null).catch(() => null) : Promise.resolve(null),
      purplleAllowed ? fetch(purplleSearchUrl, { headers: { ...COMMON_BROWSER_HEADERS, Accept: 'application/json', Origin: 'https://www.purplle.com', Referer: 'https://www.purplle.com/' }, signal: AbortSignal.timeout(4500) }).then((r) => r.ok ? r.json() as Promise<any> : null).catch(() => null) : Promise.resolve(null),
    ]);

    const apiItems: Array<{ retailer: string; item: any }> = [
      ...(Array.isArray(tira?.items || tira?.products) ? (tira.items || tira.products).map((item: any) => ({ retailer: 'Tira', item })) : []),
      ...(Array.isArray(nykaa?.response?.products || nykaa?.response?.items) ? (nykaa.response.products || nykaa.response.items).map((item: any) => ({ retailer: 'Nykaa', item })) : []),
      ...(Array.isArray(purplle?.products || purplle?.data?.products) ? (purplle.products || purplle.data.products).map((item: any) => ({ retailer: 'Purplle', item })) : []),
    ];

    for (const entry of apiItems) {
      const item = entry.item;
      const title = String(item.name || item.title || '').trim();
      const brand = String(item.brand?.name || item.brand || '').trim();
      if (!hasRelevantQueryMatch(`${brand} ${title}`, tokens, 0.4)) continue;
      const isTira = entry.retailer === 'Tira';
      const isNykaa = entry.retailer === 'Nykaa';
      const isPurplle = entry.retailer === 'Purplle';
      const availabilityStatus = isTira
        ? availabilityFromFlags(item.sellable, item.is_in_stock)
        : isNykaa
          ? availabilityFromFlags(item.is_saleable, item.in_stock)
          : availabilityFromFlags(item.in_stock, item.is_in_stock);
      const inStock = availabilityStatus === 'in_stock';
      const price = availabilityStatus !== 'out_of_stock'
        ? isTira
          ? parsePrice(item.price?.effective?.min ?? item.price?.effective?.max ?? item.price?.effective ?? item.price?.min)
          : isNykaa
            ? parsePrice(item.final_price || item.offer_price || item.discounted_price || item.price)
            : parsePrice(item.offer_price || item.price || item.special_price)
        : null;
      const mrp = isTira
        ? parsePrice(item.price?.marked?.min ?? item.price?.marked?.max ?? item.price?.marked)
        : parsePrice(item.mrp || item.price);
      const url = isTira
        ? (item.slug ? `https://www.tirabeauty.com/product/${item.slug}` : `https://www.tirabeauty.com/search?q=${encodeURIComponent(query)}`)
        : isNykaa
          ? (item.slug ? 'https://www.nykaa.com/' + String(item.slug).replace(/^\//, '') : item.id ? 'https://www.nykaa.com/p/' + item.id : 'https://www.nykaa.com/search/result/?q=' + encodeURIComponent(query))
          : (item.slug || item.url_key ? `https://www.purplle.com/product/${item.slug || item.url_key}` : `https://www.purplle.com/search?q=${encodeURIComponent(query)}`);
      const imageUrl = isPurplle
        ? item.image_url || item.media?.[0]?.url || null
        : item.medias?.[0]?.url || item.images?.[0] || item.imageUrl || item.media?.[0]?.url || null;
      const id = `${entry.retailer}-${item.id || item.slug || title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const match = [...products.values()].find((candidate) => {
        if (incompatibleHardware(`${candidate.brand} ${candidate.title}`, `${brand} ${title}`)) return false;
        const sameBrand = !brand || !candidate.brand || normalizeProductText(candidate.brand) === normalizeProductText(brand);
        const left = normalizeProductText(candidate.title);
        const right = normalizeProductText(title);
        return sameBrand && (left === right || left.includes(right) || right.includes(left));
      });
      const key = match?.id || id;
      const existing = products.get(key);
      const validPrice = price && price > 0 ? price : null;
      const priorLivePrice = existing?.source === 'live' ? existing.lowestPrice : null;
      const lowestPrice = priorLivePrice && validPrice
        ? Math.min(priorLivePrice, validPrice) : validPrice || priorLivePrice;
      const links = [...(existing?.retailerLinks || []).filter((link) => link.retailer.toLowerCase() !== entry.retailer.toLowerCase()), { retailer: entry.retailer, url, source: validPrice ? 'live' as const : 'retailer_api' as const, price: validPrice, mrp: mrp || null, inStock, availabilityStatus, updatedAt: new Date().toISOString() }];
      products.set(key, {
        id: key, title: existing?.title || title, brand: existing?.brand || brand,
        category: existing?.category || inferIndianProductCategory(query + ' ' + title), imageUrl: existing?.imageUrl || imageUrl,
        lowestPrice, mrp: Math.max(existing?.mrp || 0, mrp || 0) || null,
        discountPercent: mrp && lowestPrice && mrp > lowestPrice ? Math.round((mrp - lowestPrice) / mrp * 100) : existing?.discountPercent || 0,
        availableStores: [...new Set([...(existing?.availableStores || []), entry.retailer])],
        productUrl: validPrice ? url : existing?.productUrl || url,
        retailerLinks: links,
        offers: [...(existing?.offers || []), ...(validPrice ? [{
          retailer: entry.retailer, title, brand, imageUrl, price: validPrice, mrp: mrp && mrp >= validPrice ? mrp : null,
          discountPercent: mrp && mrp > validPrice ? Math.round((mrp - validPrice) / mrp * 100) : 0,
          inStock, availabilityStatus, url, productUrl: url, source: 'live' as const, updatedAt: new Date().toISOString(),
        }] : [])],
        source: validPrice ? 'live' : existing?.source || 'discovery',
      });
    }

    // Fetch a small, robots.txt-permitted set of discovered merchant pages and read Product JSON-LD.
    const pageCandidates = [...new Map(snippets
      .map((snippet) => ({ ...snippet, retailer: getRetailerFromUrl(snippet.url) }))
      .filter((snippet) => snippet.retailer && snippet.url.startsWith('https://'))
      .flatMap((snippet) => {
        try {
          const host = new URL(snippet.url).hostname.toLowerCase();
          return [[host, snippet] as const];
        } catch {
          return [];
        }
      })).values()].slice(0, 8);
    const scrapedPages = await Promise.all(pageCandidates.map((candidate) =>
      scrapePublicProductPage(candidate.url, query, candidate.retailer!)
    ));
    for (const scraped of scrapedPages) {
      if (!scraped) continue;
      const normalized = normalizeProductText(scraped.title);
      const existing = [...products.values()].find((candidate) => {
        if (incompatibleHardware(`${candidate.brand} ${candidate.title}`, `${scraped.brand} ${scraped.title}`)) return false;
        const sameBrand = !scraped.brand || !candidate.brand || normalizeProductText(scraped.brand) === normalizeProductText(candidate.brand);
        const left = normalizeProductText(candidate.title);
        return sameBrand && (left === normalized || left.includes(normalized) || normalized.includes(left));
      });
      const key = existing?.id || 'scraped-' + normalized.replace(/\s+/g, '-');
      const current = products.get(key);
      const link: RetailerLink = {
        retailer: scraped.retailer, url: scraped.url, source: 'live',
        price: scraped.price, mrp: scraped.mrp, inStock: scraped.inStock,
        availabilityStatus: scraped.availabilityStatus, updatedAt: new Date().toISOString(),
      };
      const links = [...(current?.retailerLinks || []).filter((entry) => entry.url !== link.url), link];
      const currentLowest = current?.source === 'live' ? current.lowestPrice : null;
      const lowestPrice = currentLowest ? Math.min(currentLowest, scraped.price) : scraped.price;
      products.set(key, {
        id: key, title: current?.title || scraped.title, brand: current?.brand || scraped.brand,
        category: current?.category || inferIndianProductCategory(query + ' ' + scraped.title), imageUrl: current?.imageUrl || scraped.imageUrl,
        lowestPrice, mrp: scraped.mrp || current?.mrp || null,
        discountPercent: scraped.mrp && scraped.mrp > lowestPrice ? Math.round((scraped.mrp - lowestPrice) / scraped.mrp * 100) : 0,
        availableStores: [...new Set([...(current?.availableStores || []), scraped.retailer])],
        productUrl: scraped.url, retailerLinks: links,
        offers: [...(current?.offers || []), {
          retailer: scraped.retailer, title: scraped.title, brand: scraped.brand, imageUrl: scraped.imageUrl,
          price: scraped.price, mrp: scraped.mrp, discountPercent: scraped.mrp && scraped.mrp > scraped.price ? Math.round((scraped.mrp - scraped.price) / scraped.mrp * 100) : 0,
          inStock: scraped.inStock, availabilityStatus: scraped.availabilityStatus, url: scraped.url, productUrl: scraped.url,
          source: 'live', updatedAt: new Date().toISOString(),
        }], source: 'live',
      });
    }

    // Search-engine snippets discover merchant pages only; snippets never become a price or stock fact.
    for (const snippet of snippets) {
      const retailer = getRetailerFromUrl(snippet.url);
      const evidenceText = `${snippet.title || ''} ${snippet.snippet || ''}`;
      if (!retailer || !isIndianMarketListing(snippet.url, evidenceText) || !isProductListingUrl(snippet.url)) continue;
      const title = String(snippet.title || '').replace(/\s*[|–-]\s*(?:buy|shop|online|price|India).*$/i, '').trim();
      if (!hasRelevantQueryMatch(title, tokens, 0.35)) continue;
      const id = 'web-' + normalizeProductText(title).replace(/\s+/g, '-');
      const existing = [...products.values()].find((candidate) => {
        if (incompatibleHardware(`${candidate.brand} ${candidate.title}`, title)) return false;
        const left = normalizeProductText(`${candidate.brand} ${candidate.title}`);
        const right = normalizeProductText(title);
        return left === right || left.includes(right) || right.includes(left);
      });
      const key = existing?.id || id;
      const current = products.get(key);
      const duplicateLink = (current?.retailerLinks || []).some((link) => link.url === snippet.url);
      const currencyEvidence = /₹|\bRs\.?\s*\d|\bINR\s*\d/i.test(evidenceText);
      const indexed = currencyEvidence ? extractPricesFromText(evidenceText) : { price: null, mrp: null };
      const availabilityStatus = 'unknown' as const;
      const discoveryLink: RetailerLink = {
        retailer, url: snippet.url, source: 'web_discovery',
        price: indexed.price, mrp: indexed.mrp, inStock: false,
        availabilityStatus, updatedAt: 'Unknown',
      };
      const links = duplicateLink ? current!.retailerLinks : [...(current?.retailerLinks || []), discoveryLink];
      products.set(key, {
        id: key, title: current?.title || title, brand: current?.brand || '',
        category: current?.category || inferIndianProductCategory(query + ' ' + title), imageUrl: current?.imageUrl || null,
        lowestPrice: current?.source === 'live' ? current.lowestPrice : indexed.price || current?.lowestPrice || null,
        mrp: indexed.mrp || current?.mrp || null,
        discountPercent: indexed.mrp && indexed.price && indexed.mrp > indexed.price ? Math.round((indexed.mrp - indexed.price) / indexed.mrp * 100) : current?.discountPercent || 0,
        availableStores: [...new Set([...(current?.availableStores || []), retailer])],
        productUrl: current?.productUrl || snippet.url,
        retailerLinks: links,
        offers: [...(current?.offers || []), ...(indexed.price ? [{
          retailer, title, imageUrl: null, price: indexed.price, mrp: indexed.mrp, discountPercent: indexed.mrp && indexed.price && indexed.mrp > indexed.price ? Math.round((indexed.mrp - indexed.price) / indexed.mrp * 100) : 0,
          inStock: false, availabilityStatus, url: snippet.url, productUrl: snippet.url,
          source: 'discovery' as const, updatedAt: 'Unknown',
        }] : [])],
        source: current?.source === 'live' ? 'live' : indexed.price ? 'discovery' : current?.source === 'snapshot' ? 'snapshot' : 'discovery',
      });
    }
  }
  return rankSearchProducts([...products.values()], query).slice(0, 60);
}

export async function discoverUniversalProducts(query: string): Promise<SearchProduct[]> {
  const products = await getSearchProducts(query);
  return products.filter((product) => product.source === 'discovery' || (product.offers || []).some((offer) => offer.source === 'discovery'));
}

export function normalizeProductText(value: string): string {
  return value.toLowerCase().replace(/&amp;/g, '&').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Keep search results unique and put products with a valid available price first. */
export function rankSearchProducts(products: SearchProduct[], query = ''): SearchProduct[] {
  const tokens = normalizeProductText(query).split(' ').filter((token) => token.length > 1);
  const unique: SearchProduct[] = [];
  for (const candidate of products) {
    const title = String(candidate.title || '').trim();
    if (!title) continue;
    const candidateText = normalizeProductText(`${candidate.brand} ${title}`);
    if (tokens.length && tokens.filter((token) => candidateText.includes(token)).length / tokens.length < 0.35) continue;
    const duplicateIndex = unique.findIndex((item) => {
      if (incompatibleHardware(`${item.brand} ${item.title}`, `${candidate.brand} ${candidate.title}`)) return false;
      const left = normalizeProductText(`${item.brand} ${item.title}`);
      const right = candidateText;
      if (left === right || left.includes(right) || right.includes(left)) return true;
      const leftTokens = new Set(left.split(' ').filter(Boolean));
      const rightTokens = new Set(right.split(' ').filter(Boolean));
      const overlap = [...leftTokens].filter((token) => rightTokens.has(token)).length;
      const sameBrand = !item.brand || !candidate.brand || normalizeProductText(item.brand) === normalizeProductText(candidate.brand);
      return sameBrand && overlap / Math.max(1, Math.min(leftTokens.size, rightTokens.size)) >= 0.8;
    });
    if (duplicateIndex < 0) {
      unique.push({ ...candidate, availableStores: [...new Set(candidate.availableStores || [])] });
      continue;
    }
    const current = unique[duplicateIndex];
    const sourceRank = (source: SearchProduct['source']) => source === 'live' ? 3 : source === 'discovery' ? 2 : 1;
    const currentRank = sourceRank(current.source);
    const candidateRank = sourceRank(candidate.source);
    const preferred = candidateRank > currentRank ? candidate : current;
    const oldPrice = current.lowestPrice && current.lowestPrice > 0 ? current.lowestPrice : null;
    const newPrice = candidate.lowestPrice && candidate.lowestPrice > 0 ? candidate.lowestPrice : null;
    const lowestPrice = currentRank === candidateRank
      ? (oldPrice && newPrice ? Math.min(oldPrice, newPrice) : oldPrice || newPrice)
      : (preferred.lowestPrice && preferred.lowestPrice > 0 ? preferred.lowestPrice : null);
    const mrp = currentRank === candidateRank
      ? Math.max(current.mrp || 0, candidate.mrp || 0) || null
      : preferred.mrp || null;
    unique[duplicateIndex] = {
      ...preferred,
      brand: preferred.brand || current.brand || candidate.brand,
      imageUrl: preferred.imageUrl || current.imageUrl || candidate.imageUrl,
      productUrl: preferred.productUrl || current.productUrl || candidate.productUrl,
      lowestPrice: lowestPrice || null,
      mrp,
      source: preferred.source,
      retailerLinks: [...(current.retailerLinks || []), ...(candidate.retailerLinks || [])],
      availableStores: [...new Set([...current.availableStores, ...candidate.availableStores])],
      discountPercent: mrp && lowestPrice && mrp > lowestPrice ? Math.round((mrp - lowestPrice) / mrp * 100) : 0,
    };
  }
  return unique.sort((a, b) => Number(Boolean(b.lowestPrice)) - Number(Boolean(a.lowestPrice)) || b.availableStores.length - a.availableStores.length || (a.lowestPrice || Number.MAX_SAFE_INTEGER) - (b.lowestPrice || Number.MAX_SAFE_INTEGER));
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};

const COMMON_BROWSER_HEADERS: Record<string, string> = {
  'User-Agent': 'PriceWiseBot/1.0 (+https://github.com/master2007-star/beauty)',
  'Accept-Language': 'en-IN,en;q=0.9',
  'Accept':
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,application/json,*/*;q=0.8',
};

/**
 * Universal price string cleaner & parser (e.g. "₹599", "Rs. 1,499.00", "599")
 */
export function parsePrice(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') {
    return isFinite(val) && val > 0 ? Math.round(val) : null;
  }
  const str = String(val).replace(/\xa0/g, ' ').trim();
  const match = str.match(/(?:₹|rs\.?|inr)?\s*(\d{1,2}(?:,\d{2})*,\d{3}(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(k|thousand|lakh|lac)?/i);
  if (match) {
    let num = parseFloat(match[1].replace(/,/g, ''));
    const scale = (match[2] || '').toLowerCase();
    if (scale === 'k' || scale === 'thousand') num *= 1000;
    if (scale === 'lakh' || scale === 'lac') num *= 100000;
    return !isNaN(num) && num > 0 ? Math.round(num) : null;
  }
  return null;
}

/**
 * Extract price and MRP from freeform search snippet text
 */
function extractPricesFromText(text: string): { price: number | null; mrp: number | null } {
  let mrp: number | null = null;
  let price: number | null = null;

  // Search for explicit MRP patterns first
  const mrpMatch = text.match(/(?:m\.?r\.?p\.?|original price|was|list price)[\s:₹rs\.]*([\d,]+)/i);
  if (mrpMatch) {
    mrp = parsePrice(mrpMatch[1]);
  }

  // Find all currency occurrences
  const matches = [...text.matchAll(/(?:₹|rs\.?|inr)\s*([\d,]+)/gi)];
  for (const m of matches) {
    const val = parsePrice(m[1]);
    if (val && val !== mrp) {
      price = val;
      break;
    }
  }

  if (price && mrp && mrp < price) {
    // Swap if inverted
    const temp = price;
    price = mrp;
    mrp = temp;
  }

  return { price, mrp };
}

/**
 * Multi-layer web search snippet extraction: DuckDuckGo -> Yahoo Search -> Bing RSS
 */
async function fetchWebSnippets(
  query: string
): Promise<Array<{ url: string; title: string; snippet: string }>> {
  const results: Array<{ url: string; title: string; snippet: string }> = [];

  // 1. DuckDuckGo HTML with 4.5s timeout
  try {
    const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const resp = await fetch(ddgUrl, {
      headers: COMMON_BROWSER_HEADERS,
      signal: AbortSignal.timeout(4500),
      cf: { cacheTtl: 900, cacheEverything: true },
    } as any);
    if (resp.ok) {
      const html = await resp.text();
      const regex =
        /<h2[^>]*class="[^"]*result__title[^"]*"[\s\S]*?<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(html)) !== null) {
        const rawUrl = match[1];
        const uddgMatch = rawUrl.match(/uddg=([^&]+)/);
        const url = uddgMatch ? decodeURIComponent(uddgMatch[1]) : rawUrl;
        const title = match[2].replace(/<[^>]+>/g, '').trim();
        const snippet = match[3].replace(/<[^>]+>/g, '').trim();
        if (url.startsWith('http')) {
          results.push({ url, title, snippet });
        }
      }
    }
  } catch {
    // Fallback to Yahoo
  }

  // 2. Yahoo Search Fallback if DDG returned no results
  if (results.length === 0) {
    try {
      const yahooUrl = `https://search.yahoo.com/search?p=${encodeURIComponent(query)}`;
      const resp = await fetch(yahooUrl, {
        headers: COMMON_BROWSER_HEADERS,
        signal: AbortSignal.timeout(4500),
        cf: { cacheTtl: 900, cacheEverything: true },
      } as any);
      if (resp.ok) {
        const html = await resp.text();
        const regex =
          /<h3[^>]*>[\s\S]*?<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<div[^>]*class="[^"]*compText[^"]*"[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/gi;
        let match: RegExpExecArray | null;
        while ((match = regex.exec(html)) !== null) {
          const rawUrl = match[1];
          const ruMatch = rawUrl.match(/\/RU=([^/]+)/);
          const url = ruMatch ? decodeURIComponent(ruMatch[1]) : rawUrl;
          const title = match[2].replace(/<[^>]+>/g, '').trim();
          const snippet = match[3].replace(/<[^>]+>/g, '').trim();
          if (url.startsWith('http')) {
            results.push({ url, title, snippet });
          }
        }
      }
    } catch {
      // Fallback to Bing RSS
    }
  }

  // 3. Bing RSS Fallback
  if (results.length === 0) {
    try {
      const bingRss = `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss`;
      const resp = await fetch(bingRss, {
        headers: COMMON_BROWSER_HEADERS,
        signal: AbortSignal.timeout(4500),
        cf: { cacheTtl: 900, cacheEverything: true },
      } as any);
      if (resp.ok) {
        const xml = await resp.text();
        const itemRegex =
          /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?<description>([\s\S]*?)<\/description>[\s\S]*?<\/item>/gi;
        let m: RegExpExecArray | null;
        while ((m = itemRegex.exec(xml)) !== null) {
          const title = m[1].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').trim();
          const url = m[2].replace(/<!\[CDATA\[|\]\]>/g, '').trim();
          const snippet = m[3].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').trim();
          if (url.startsWith('http')) {
            results.push({ url, title, snippet });
          }
        }
      }
    } catch {
      // Ignore
    }
  }

  return results;
}

/**
 * Fetch verified snapshot prices from GitHub raw live-prices.json
 */
async function fetchCatalogMatches(query: string, productId = ''): Promise<RetailerCompareResult[]> {
  try {
    const rawUrl =
      'https://raw.githubusercontent.com/master2007-star/beauty/main/frontend/public/data/live-prices.json';
    const resp = await fetch(rawUrl, {
      signal: AbortSignal.timeout(4500),
      cf: { cacheTtl: 600, cacheEverything: true },
    } as any);
    if (!resp.ok) return [];

    const data = (await resp.json()) as any;
    const products = Object.values(data.products || {}) as any[];
    const tokens = query
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 1);
    if (tokens.length === 0) return [];

    const requestedId = productId.trim().toLowerCase();
    let bestProduct: any = requestedId
      ? products.find((prod) => String(prod.productId || prod.id || '').toLowerCase() === requestedId) || null
      : null;
    let bestScore = 0;

    for (const prod of bestProduct ? [] : products) {
      const hay = `${prod.brand || ''} ${prod.productName || ''}`.toLowerCase();
      let matched = 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) matched++;
      }
      const score = matched / tokens.length;
      if (matched > 0 && score >= 0.4 && score > bestScore) {
        bestScore = score;
        bestProduct = prod;
      }
    }

    if (!bestProduct || !Array.isArray(bestProduct.offers)) return [];

    const out: RetailerCompareResult[] = [];
    for (const offer of bestProduct.offers) {
      const price = parsePrice(offer.price);
      if (!price) continue;
      const mrp = parsePrice(offer.originalPrice);
      const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;

      const storeMap: Record<string, string> = {
        nykaa: 'Nykaa',
        tira: 'Tira Beauty',
        amazon: 'Amazon India',
        purplle: 'Purplle',
        myntra: 'Myntra',
      };
      const retailer =
        storeMap[String(offer.storeId || '').toLowerCase()] || offer.storeName || 'Store';
      const cleanTitle = `${bestProduct.brand ? bestProduct.brand + ' ' : ''}${
        bestProduct.productName || query
      }`.trim();
      const directUrl = offer.purchaseUrl || offer.resolvedUrl || '';

      out.push({
        retailer,
        title: cleanTitle,
        productTitle: cleanTitle,
        imageUrl: offer.imageUrl || bestProduct.imageUrl || null,
        price,
        mrp,
        discountPercent,
        url: directUrl,
        productUrl: directUrl,
        inStock: offer.inStock === true,
        source: 'snapshot',
        updatedAt: offer.lastUpdated || offer.lastChecked || data.updatedAt || new Date().toISOString(),
      });
    }
    return out;
  } catch {
    return [];
  }
}

/** Normalize offers so invalid prices never win and stock status controls deal ranking. */
export function normalizeCompareResults(results: RetailerCompareResult[]) {
  const byRetailer = new Map<string, RetailerCompareResult>();
  for (const candidate of results) {
    const price = parsePrice(candidate.price);
    if (!candidate.retailer?.trim() || !price) continue;
    const mrp = parsePrice(candidate.mrp);
    const normalized: RetailerCompareResult = {
      ...candidate,
      price,
      mrp: mrp && mrp >= price ? mrp : null,
      discountPercent: mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0,
      inStock: candidate.availabilityStatus === 'in_stock' || candidate.inStock === true,
      availabilityStatus: candidate.availabilityStatus || (candidate.inStock === true ? 'in_stock' : 'unknown'),
      url: candidate.url || candidate.productUrl || '',
      productUrl: candidate.productUrl || candidate.url || '',
    };
    const key = candidate.retailer.toLowerCase().replace(/[^a-z0-9]/g, '');
    const previous = byRetailer.get(key);
    const sourceRank = (source: RetailerCompareResult['source']) => source === 'live' ? 3 : source === 'discovery' ? 2 : 1;
    const candidateIsBetter = !previous
      || sourceRank(normalized.source) > sourceRank(previous.source)
      || (sourceRank(normalized.source) === sourceRank(previous.source) && normalized.inStock && !previous.inStock)
      || (sourceRank(normalized.source) === sourceRank(previous.source) && normalized.inStock === previous.inStock && normalized.price < previous.price);
    if (candidateIsBetter) byRetailer.set(key, normalized);
  }
  const normalized = [...byRetailer.values()].sort((a, b) => Number(b.inStock) - Number(a.inStock) || a.price - b.price);
  const inStock = normalized.filter((offer) => offer.source === 'live' && offer.availabilityStatus === 'in_stock' && offer.inStock && offer.price > 0);
  const bestPrice = inStock.length ? inStock[0].price : null;
  const highestPrice = inStock.length ? Math.max(...inStock.map((offer) => offer.price)) : null;
  return { results: normalized, bestPrice, highestPrice, savings: bestPrice !== null && highestPrice !== null ? Math.max(0, highestPrice - bestPrice) : 0 };
}

// ==============================================================================
// Store Handlers
// ==============================================================================

/**
 * 1. Tira Beauty: Search API with HTML snippet fallback
 */
async function fetchTira(query: string): Promise<RetailerCompareResult | null> {
  const directSearchUrl = `https://www.tirabeauty.com/search?q=${encodeURIComponent(query)}`;

  // 1. Tira Public JSON Search API with timeout
  try {
    const apiUrl = `https://www.tirabeauty.com/ext/search/application/api/v1.0/products?q=${encodeURIComponent(
      query
    )}&page_size=3`;
    const resp = await fetch(apiUrl, {
      headers: {
        ...COMMON_BROWSER_HEADERS,
        'Accept': 'application/json, text/plain, */*',
        'Origin': 'https://www.tirabeauty.com',
        'Referer': 'https://www.tirabeauty.com/',
      },
      signal: AbortSignal.timeout(4500),
      cf: { cacheTtl: 900, cacheEverything: true },
    } as any);

    if (resp.ok) {
      const data = (await resp.json()) as any;
      const items = data.items || data.products || [];
      if (Array.isArray(items) && items.length > 0) {
        const item = items[0];
        const availabilityStatus = availabilityFromFlags(item.sellable, item.is_in_stock);
        const price = availabilityStatus === 'out_of_stock' ? null : parsePrice(
          item.price?.effective?.min ??
            item.price?.effective?.max ??
            item.price?.effective ??
            item.price?.min
        );
        const mrp = parsePrice(
          item.price?.marked?.min ??
            item.price?.marked?.max ??
            item.price?.marked
        );
        const title = item.name || `${item.brand?.name || 'Tira'} ${query}`.trim();
        const slug = item.slug;
        const imageUrl =
          item.medias?.[0]?.url ||
          item.images?.[0] ||
          item.media?.[0]?.url ||
          null;
        const inStock = availabilityStatus === 'in_stock';

        if (price && price > 0) {
          const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          const url = slug ? `https://www.tirabeauty.com/product/${slug}` : directSearchUrl;
          return {
            retailer: 'Tira Beauty',
            title,
            productTitle: title,
            imageUrl,
            price,
            mrp: mrp && mrp >= price ? mrp : null,
            discountPercent,
            url,
            productUrl: url,
            inStock,
            availabilityStatus,
            source: 'live',
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // Fall back to snippets
  }

  // 2. Search snippet fallback for Tira
  try {
    const snippets = await fetchWebSnippets(`site:tirabeauty.com/product/ ${query}`);
    for (const s of snippets) {
      if (s.url.includes('tirabeauty.com/product/')) {
        const { price, mrp } = extractPricesFromText(`${s.title} ${s.snippet}`);
        const slugMatch = s.url.match(/tirabeauty\.com\/product\/([^/?#&]+)/);
        const cleanUrl = slugMatch
          ? `https://www.tirabeauty.com/product/${slugMatch[1]}`
          : s.url;
        const cleanTitle = s.title.replace(/[\-–|]\s*Tira.*$/i, '').trim();

        if (price && price > 0) {
          const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          return {
            retailer: 'Tira Beauty',
            title: cleanTitle || query,
            productTitle: cleanTitle || query,
            imageUrl: null,
            price,
            mrp: mrp && mrp >= price ? mrp : null,
            discountPercent,
            url: cleanUrl,
            productUrl: cleanUrl,
            inStock: false,
            availabilityStatus: 'unknown',
            source: 'discovery',
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

/**
 * 2. Nykaa: Search API + Search snippets for /p/ links
 */
async function fetchNykaa(query: string): Promise<RetailerCompareResult | null> {
  const directSearchUrl = `https://www.nykaa.com/search/result/?q=${encodeURIComponent(query)}`;

  // 1. Nykaa App API with timeout
  try {
    const apiUrl = `https://www.nykaa.com/app-api/index.php/products/search?q=${encodeURIComponent(
      query
    )}&page=1`;
    const resp = await fetch(apiUrl, {
      headers: {
        ...COMMON_BROWSER_HEADERS,
        'Origin': 'https://www.nykaa.com',
        'Referer': 'https://www.nykaa.com/',
      },
      signal: AbortSignal.timeout(4500),
      cf: { cacheTtl: 900, cacheEverything: true },
    } as any);

    if (resp.ok) {
      const data = (await resp.json()) as any;
      const respObj = data.response || {};
      const products = respObj.products || respObj.items || [];
      if (Array.isArray(products) && products.length > 0) {
        const p = products[0];
        const availabilityStatus = availabilityFromFlags(p.is_saleable, p.in_stock);
        const price = availabilityStatus === 'out_of_stock' ? null : parsePrice(
          p.final_price || p.offer_price || p.discounted_price || p.price
        );
        const mrp = parsePrice(p.mrp || p.price);
        const title = p.title || p.name || query;
        const slug = p.slug || (p.id ? `p/${p.id}` : null);
        const imageUrl = p.imageUrl || p.media?.[0]?.url || null;
        const inStock = availabilityStatus === 'in_stock';

        if (price && price > 0) {
          const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          const url = slug
            ? slug.startsWith('http')
              ? slug
              : `https://www.nykaa.com/${slug.replace(/^\//, '')}`
            : directSearchUrl;
          return {
            retailer: 'Nykaa',
            title,
            productTitle: title,
            imageUrl,
            price,
            mrp: mrp && mrp >= price ? mrp : null,
            discountPercent,
            url,
            productUrl: url,
            inStock,
            availabilityStatus,
            source: 'live',
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // Fall back to snippets
  }

  // 2. Search snippet fallback for Nykaa /p/ products
  try {
    const snippets = await fetchWebSnippets(`site:nykaa.com/p/ ${query}`);
    for (const s of snippets) {
      if (s.url.includes('nykaa.com') && s.url.includes('/p/')) {
        const { price, mrp } = extractPricesFromText(`${s.title} ${s.snippet}`);
        const pMatch = s.url.match(/(https:\/\/www\.nykaa\.com\/[^?#&]*\/p\/\d+)/);
        const cleanUrl = pMatch ? pMatch[1] : s.url;
        const cleanTitle = s.title.replace(/[\-–|]\s*Nykaa.*$/i, '').trim();

        if (price && price > 0) {
          const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          return {
            retailer: 'Nykaa',
            title: cleanTitle || query,
            productTitle: cleanTitle || query,
            imageUrl: null,
            price,
            mrp: mrp && mrp >= price ? mrp : null,
            discountPercent,
            url: cleanUrl,
            productUrl: cleanUrl,
            inStock: false,
            source: 'discovery',
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

/**
 * 3. Amazon India: Search snippets for /dp/ ASIN links
 */
async function fetchAmazon(query: string): Promise<RetailerCompareResult | null> {
  try {
    const snippets = await fetchWebSnippets(`site:amazon.in/dp/ ${query}`);
    for (const s of snippets) {
      const asinMatch = s.url.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
      if (asinMatch) {
        const asin = asinMatch[1].toUpperCase();
        const { price, mrp } = extractPricesFromText(`${s.title} ${s.snippet}`);
        const cleanTitle = s.title
          .replace(/[\-–|]\s*Amazon(\.in)?.*$/i, '')
          .replace(/Amazon\.in\s*:\s*/i, '')
          .trim();

        if (price && price > 0) {
          const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          const url = `https://www.amazon.in/dp/${asin}`;
          return {
            retailer: 'Amazon India',
            title: cleanTitle || query,
            productTitle: cleanTitle || query,
            imageUrl: null,
            price,
            mrp: mrp && mrp >= price ? mrp : null,
            discountPercent,
            url,
            productUrl: url,
            inStock: false,
            source: 'discovery',
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

/**
 * 4. Purplle: Search API / Search snippets for /product/ links
 */
async function fetchPurplle(query: string): Promise<RetailerCompareResult | null> {
  // 1. Purplle Search API with timeout
  try {
    const apiUrl = `https://www.purplle.com/api/v1/search?query=${encodeURIComponent(query)}`;
    if (!(await isAllowedByRobots(apiUrl))) throw new Error('Purplle robots policy disallows this endpoint');
    const resp = await fetch(apiUrl, {
      headers: COMMON_BROWSER_HEADERS,
      signal: AbortSignal.timeout(4500),
      cf: { cacheTtl: 900, cacheEverything: true },
    } as any);

    if (resp.ok) {
      const data = (await resp.json()) as any;
      const products = data.products || data.data?.products || [];
      if (Array.isArray(products) && products.length > 0) {
        const p = products[0];
        const availabilityStatus = availabilityFromFlags(p.in_stock, p.is_in_stock);
        const price = availabilityStatus === 'out_of_stock' ? null : parsePrice(p.offer_price || p.price || p.special_price);
        const mrp = parsePrice(p.mrp || p.price);
        const title = p.name || p.title || query;
        const slug = p.slug || p.url_key;
        if (price && price > 0) {
          const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          const url = slug ? `https://www.purplle.com/product/${slug}` : `https://www.purplle.com/search?q=${encodeURIComponent(query)}`;
          return {
            retailer: 'Purplle',
            title,
            productTitle: title,
            imageUrl: p.image_url || p.media?.[0]?.url || null,
            price,
            mrp: mrp && mrp >= price ? mrp : null,
            discountPercent,
            url,
            productUrl: url,
            inStock: p.in_stock === true,
            availabilityStatus,
            source: 'live',
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // Continue to snippet search
  }

  // 2. Search snippets for Purplle
  try {
    const snippets = await fetchWebSnippets(`site:purplle.com/product/ ${query}`);
    for (const s of snippets) {
      if (s.url.includes('purplle.com/product/')) {
        const { price, mrp } = extractPricesFromText(`${s.title} ${s.snippet}`);
        const slugMatch = s.url.match(/purplle\.com\/product\/([^/?#&]+)/);
        const cleanUrl = slugMatch
          ? `https://www.purplle.com/product/${slugMatch[1]}`
          : s.url;
        const cleanTitle = s.title
          .replace(/[\-–|]\s*Purplle.*$/i, '')
          .replace(/Purplle\.com\s*:\s*/i, '')
          .trim();

        if (price && price > 0) {
          const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          return {
            retailer: 'Purplle',
            title: cleanTitle || query,
            productTitle: cleanTitle || query,
            imageUrl: null,
            price,
            mrp: mrp && mrp >= price ? mrp : null,
            discountPercent,
            url: cleanUrl,
            productUrl: cleanUrl,
            inStock: false,
            source: 'discovery',
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

/**
 * 5. Myntra: Search snippets for /buy links
 */
async function fetchMyntra(query: string): Promise<RetailerCompareResult | null> {
  try {
    const snippets = await fetchWebSnippets(`site:myntra.com ${query}`);
    for (const s of snippets) {
      if (s.url.includes('myntra.com') && (s.url.includes('/buy') || /\/\d+(\/|$)/.test(s.url))) {
        const { price, mrp } = extractPricesFromText(`${s.title} ${s.snippet}`);
        const cleanTitle = s.title
          .replace(/[\-–|]\s*Myntra.*$/i, '')
          .replace(/^Buy\s+/i, '')
          .trim();
        const buyMatch = s.url.match(/(https:\/\/www\.myntra\.com\/[^?#&]*\/buy)/);
        const cleanUrl = buyMatch ? buyMatch[1] : s.url;

        if (price && price > 0) {
          const discountPercent = mrp && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          return {
            retailer: 'Myntra',
            title: cleanTitle || query,
            productTitle: cleanTitle || query,
            imageUrl: null,
            price,
            mrp: mrp && mrp >= price ? mrp : null,
            discountPercent,
            url: cleanUrl,
            productUrl: cleanUrl,
            inStock: false,
            availabilityStatus: availabilityFromText(s.snippet),
            source: 'discovery',
            updatedAt: new Date().toISOString(),
          };
        }
      }
    }
  } catch {
    // Ignore
  }

  return null;
}

// ==============================================================================
// Cloudflare Worker Fetch Handler
// ==============================================================================

export default {
  async fetch(request: Request): Promise<Response> {
    // Handle CORS Preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: CORS_HEADERS,
      });
    }

    const url = new URL(request.url);

    // Root status & Health Check
    if (url.pathname === '/' || url.pathname === '/health') {
      return new Response(
        JSON.stringify(
          {
            status: 'ok',
            service: 'PriceWise Universal Shopping Discovery & Compare API',
            version: '3.0.0',
            runtime: 'Cloudflare Worker (Edge)',
            endpoints: ['/search?q=<product query>', '/compare?q=<product query>&id=<optional product id>'],
            supportedRetailers: ['Dynamic retailer discovery from public Indian shopping search results', 'Tira', 'Nykaa', 'Amazon India', 'Purplle', 'Myntra', 'Flipkart', 'Croma', 'Reliance Digital', 'Vijay Sales', 'Tata CLiQ', 'AJIO', 'JioMart', 'Meesho', 'Snapdeal', 'BigBasket', 'Blinkit', 'Zepto'],
            resilience: [
              'Public retailer search endpoints and search-engine product discovery',
              'Robots.txt-aware Product JSON-LD scraping for INR offers',
              'Discovery, snapshot and verified live prices are kept distinct',
            ],
          },
          null,
          2
        ),
        {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            'Content-Type': 'application/json; charset=utf-8',
          },
        }
      );
    }

    // Multi-retailer product comparison endpoint: /compare?q=<query>
    if (url.pathname === '/search' || url.pathname === '/api/search') {
      const query = (url.searchParams.get('q') || '').trim().slice(0, 120);
      if (query.length < 2) return new Response(JSON.stringify({ error: 'Search query must contain at least 2 characters.' }), { status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } });
      const products = await getSearchProducts(query);
      return new Response(JSON.stringify({ query, total: products.length, products }), {
        status: 200,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=30, s-maxage=60' },
      });
    }

    if (url.pathname === '/compare' || url.pathname === '/api/compare') {
      const q = (url.searchParams.get('q') || url.searchParams.get('title') || '').trim().slice(0, 120);
      const productId = (url.searchParams.get('id') || url.searchParams.get('productId') || '').trim();
      if (!q) {
        return new Response(
          JSON.stringify({
            error: "Query parameter 'q' is required. Example: /compare?q=Minimalist+Niacinamide",
          }),
          {
            status: 400,
            headers: {
              ...CORS_HEADERS,
              'Content-Type': 'application/json; charset=utf-8',
            },
          }
        );
      }

      // Concurrently query all 5 retailers with 4.5s max timeouts
      const [amazonRes, myntraRes, catalogMatches, discoveredProducts] =
        await Promise.all([
          fetchAmazon(q).catch(() => null),
          fetchMyntra(q).catch(() => null),
          fetchCatalogMatches(q, productId).catch(() => []),
          getSearchProducts(q).catch(() => []),
        ]);
      const scrapedOffers: RetailerCompareResult[] = discoveredProducts.flatMap((product) =>
        product.retailerLinks.flatMap((link) => {
          if (!link.price || link.price <= 0 || !['live', 'snapshot', 'web_discovery'].includes(link.source)) return [];
          return [{
            retailer: link.retailer,
            title: product.brand ? `${product.brand} ${product.title}` : product.title,
            imageUrl: product.imageUrl,
            price: link.price,
            mrp: link.mrp || null,
            discountPercent: link.mrp && link.mrp > link.price ? Math.round((link.mrp - link.price) / link.mrp * 100) : 0,
            inStock: link.inStock === true,
            url: link.url,
            productUrl: link.url,
            source: link.source === 'live' ? 'live' as const : link.source === 'web_discovery' ? 'discovery' as const : 'snapshot' as const,
            availabilityStatus: link.availabilityStatus || (link.inStock === true ? 'in_stock' : 'unknown'),
            updatedAt: link.updatedAt || new Date().toISOString(),
          }];
        })
      );
      const normalized = normalizeCompareResults([
        amazonRes, myntraRes, ...catalogMatches, ...scrapedOffers,
      ].filter((result): result is RetailerCompareResult => Boolean(result)));

      const responsePayload: CompareApiResponse = {
        query: q,
        updatedAt: new Date().toISOString(),
        bestPrice: normalized.bestPrice,
        highestPrice: normalized.highestPrice,
        savings: normalized.savings,
        results: normalized.results,
      };

      return new Response(JSON.stringify(responsePayload, null, 2), {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=15, s-maxage=30',
        },
      });
    }

    return new Response(
      JSON.stringify({ error: 'Not Found', path: url.pathname }),
      {
        status: 404,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'application/json; charset=utf-8',
        },
      }
    );
  },
};
