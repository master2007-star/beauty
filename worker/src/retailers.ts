export interface RetailerMatch {
  name: string;
  domain: string;
  known: boolean;
}

const DIRECTORY: Array<{ name: string; domains: string[] }> = [
  { name: 'Amazon India', domains: ['amazon.in'] },
  { name: 'Flipkart', domains: ['flipkart.com'] },
  { name: 'Croma', domains: ['croma.com'] },
  { name: 'Reliance Digital', domains: ['reliancedigital.in'] },
  { name: 'Vijay Sales', domains: ['vijaysales.com'] },
  { name: 'Tata CLiQ', domains: ['tatacliq.com'] },
  { name: 'Nykaa', domains: ['nykaa.com'] },
  { name: 'Tira Beauty', domains: ['tirabeauty.com'] },
  { name: 'Purplle', domains: ['purplle.com'] },
  { name: 'Myntra', domains: ['myntra.com'] },
  { name: 'AJIO', domains: ['ajio.com'] },
  { name: 'Nike India', domains: ['nike.com'] },
  { name: 'Samsung India', domains: ['samsung.com'] },
  { name: 'Apple India', domains: ['apple.com'] },
  { name: 'MDComputers', domains: ['mdcomputers.in'] },
  { name: 'PrimeABGB', domains: ['primeabgb.com'] },
  { name: 'Vedant Computers', domains: ['vedantcomputers.com'] },
  { name: 'EliteHubs', domains: ['elitehubs.com'] },
];

const EXCLUDED = new Set([
  'google.com', 'bing.com', 'duckduckgo.com', 'yahoo.com', 'youtube.com', 'reddit.com',
  'wikipedia.org', 'britannica.com', 'gsmarena.com', '91mobiles.com', 'techradar.com',
  'theverge.com', 'tomsguide.com', 'facebook.com', 'instagram.com',
]);

export function cleanHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
}

export function identifyRetailer(urlValue: string): RetailerMatch | null {
  let url: URL;
  try { url = new URL(urlValue); } catch { return null; }
  if (url.protocol !== 'https:') return null;
  const domain = cleanHostname(url.hostname);
  if ([...EXCLUDED].some((blocked) => domain === blocked || domain.endsWith(`.${blocked}`)) || /(^|\.)(news|blog|review|wiki|forum|support)\./i.test(domain)) return null;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(domain) || domain === 'localhost') return null;
  for (const retailer of DIRECTORY) {
    if (retailer.domains.some((entry) => domain === entry || domain.endsWith(`.${entry}`))) {
      return { name: retailer.name, domain, known: true };
    }
  }
  const parts = domain.split('.');
  if (parts.length < 2) return null;
  const multiLabelSuffixes = new Set(['co.in', 'com.in', 'net.in', 'org.in', 'gov.in', 'co.uk', 'com.au', 'co.nz', 'co.za', 'com.sg', 'com.my']);
  const suffix = parts.slice(-2).join('.');
  const slug = multiLabelSuffixes.has(suffix) ? parts.at(-3)! : parts.at(-2)!;
  const name = slug.replace(/[-_]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
  return name ? { name, domain, known: false } : null;
}

export function isIndianMarketListing(urlValue: string, evidenceText = ''): boolean {
  let url: URL;
  try { url = new URL(urlValue); } catch { return false; }
  if (url.protocol !== 'https:') return false;
  const retailer = identifyRetailer(urlValue);
  if (!retailer) return false;
  const host = cleanHostname(url.hostname);
  if (host.endsWith('.in')) return true;

  const indiaPathHosts = new Set(['apple.com', 'nike.com', 'samsung.com']);
  if ([...indiaPathHosts].some((domain) => host === domain || host.endsWith(`.${domain}`))) {
    return /(?:^|\/)in(?:\/|$)/i.test(url.pathname);
  }
  if (retailer.known) return true;
  return /(?:₹|\bINR\b|\bRs\.?\s*\d|\bIndia\b|\bIndian\b)/i.test(evidenceText);
}

export function isProductListingUrl(urlValue: string): boolean {
  const retailer = identifyRetailer(urlValue);
  if (!retailer) return false;
  const url = new URL(urlValue);
  const path = url.pathname.toLowerCase();
  if (!path || path === '/') return false;
  if (/\/(search|searchall|category|categories|collection|collections|brand|brands|help|support|account|login|checkout|cart)(\/|$)/i.test(path)) return false;

  const explicitProductPath = /\/(dp|gp\/product|product|products|p|buy|itm|item)(\/|$)/i.test(path)
    || /\/(?:[a-z0-9-]+\/)?p\/[a-z0-9-]+(?:\/|$)/i.test(path)
    || /\/(?:[a-z0-9-]+\/){2,}[0-9]{5,}(?:\/|$)/i.test(path);
  if (explicitProductPath) return true;

  // Myntra and some catalogues use canonical product slugs without a /product/ segment.
  const segments = path.split('/').filter(Boolean);
  return retailer.known && segments.length >= 2;
}

export interface HardwareSpecifications {
  ram: string | null;
  storage: string | null;
  gpu: string | null;
}

export function extractHardwareSpecifications(value: string): HardwareSpecifications {
  const text = value.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ');
  const ramMatch = text.match(/\b(4|6|8|12|16|18|24|32|48|64|96|128)\s?gb\s?(?:ddr[3455x]?\s?)?ram\b|\b(4|6|8|12|16|18|24|32|48|64|96|128)\s?gb\s?ddr[3455x]?\b/i);
  const explicitStorage = text.match(/\b(1|2|4|16|32|64|128|256|512|1024|2048|4096)\s?(gb|tb)\s*(?:ssd|hdd|storage|nvme|rom)\b/i);
  const genericStorageCandidates = [...text.matchAll(/\b(1|2|4|16|32|64|128|256|512|1024|2048|4096)\s?(gb|tb)\b/gi)];
  const storageMatch = explicitStorage || genericStorageCandidates.find((match) => {
    const suffix = text.slice((match.index || 0) + match[0].length);
    return !/^\s*(?:ram|ddr[3455x]?\b)/i.test(suffix);
  }) || null;
  const gpuMatch = text.match(/\b(rtx\s?\d{4}(?:\s?ti|\s?super)?|gtx\s?\d{4}(?:\s?ti)?|rx\s?\d{4}(?:\s?xt|\s?xtx)?)\b/i);
  const ram = ramMatch ? `${ramMatch[1] || ramMatch[2]}GB` : null;
  const storage = storageMatch ? `${Number(storageMatch[1]) * (storageMatch[2].toLowerCase() === 'tb' ? 1024 : 1)}GB` : null;
  const gpu = gpuMatch ? gpuMatch[1].replace(/\s+/g, ' ').toUpperCase() : null;
  return { ram, storage, gpu };
}

export function incompatibleHardware(left: string, right: string): boolean {
  const a = extractHardwareSpecifications(left);
  const b = extractHardwareSpecifications(right);
  return Boolean((a.ram && b.ram && a.ram !== b.ram)
    || (a.storage && b.storage && a.storage !== b.storage)
    || (a.gpu && b.gpu && a.gpu !== b.gpu));
}

export function inferIndianProductCategory(value: string): string {
  const text = value.toLowerCase();
  if (/smartphone|mobile phone|iphone|galaxy|pixel/.test(text)) return 'smartphones';
  if (/laptop|notebook|ultrabook/.test(text)) return 'laptops';
  if (/graphics card|gpu|motherboard|processor|cpu|ram|ssd|pc case|power supply/.test(text)) return 'pc-components';
  if (/playstation|xbox|nintendo|gaming|controller|console/.test(text)) return 'gaming';
  if (/tv|television|monitor|headphone|earbuds|tablet|camera|electronics/.test(text)) return 'electronics';
  if (/sneaker|shoes|footwear|sandals|heels|boots/.test(text)) return 'footwear';
  if (/watch|smartwatch/.test(text)) return 'watches';
  if (/shirt|jeans|dress|jacket|clothing|apparel|kurta|saree/.test(text)) return 'fashion';
  if (/refrigerator|washing machine|air conditioner|microwave|mixer|vacuum/.test(text)) return 'home-appliances';
  if (/sofa|table|chair|bed|wardrobe|furniture/.test(text)) return 'furniture';
  if (/\b(car|automotive|vehicle|motorcycle|scooter|scooty|tyre|tire|dashcam|helmet)\b/.test(text)) return 'automotive';
  if (/serum|sunscreen|skincare|makeup|lipstick|beauty|cleanser|moistur/.test(text)) return 'beauty';
  return 'general';
}
