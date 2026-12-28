import { plausibleQuote, plausibleQuotes } from '../../../worker/src/feedQuality';
import { z } from 'zod';
import type {
  AvailabilityStatus,
  ObservationSourceType,
  Product,
  RetailerOffer,
  VerificationStatus,
} from '../types';

export const ObservationSourceTypeSchema = z.enum([
  'verified_retailer',
  'imported_historical',
  'user_entered',
  'sample_demo',
  'unknown',
]);

export const VerificationStatusSchema = z.enum([
  'verified',
  'imported',
  'self_reported',
  'sample',
  'unverified',
]);

export const AvailabilityStatusSchema = z.enum([
  'in_stock',
  'limited_stock',
  'out_of_stock',
  'unknown',
]);

export const PriceObservationSchema = z.object({
  id: z.string().min(1),
  productId: z.string().min(1),
  retailer: z.string().min(1),
  observedPrice: z.number().finite().positive().nullable(),
  originalMrp: z.number().finite().positive().nullable().optional(),
  currency: z.literal('INR'),
  observedAt: z.string().nullable(),
  sourceType: ObservationSourceTypeSchema,
  verificationStatus: VerificationStatusSchema,
  availability: AvailabilityStatusSchema,
  variant: z.string().optional(),
  url: z.string().nullable().optional(),
  note: z.string().optional(),
});

export const WishlistItemSchema = z.object({
  productId: z.string().min(1),
  addedAt: z.string().min(1),
  targetPrice: z.number().finite().positive().nullable(),
  alertEnabled: z.boolean(),
  note: z.string().optional(),
});

export const ProductCatalogSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  brand: z.string().min(1),
  category: z.enum(['skincare', 'makeup', 'haircare', 'bodycare']),
  quantity: z.string().min(1),
  price: z.number().finite().nonnegative(),
  originalPrice: z.number().finite().positive().optional(),
  barcode: z.string().optional(),
});

/**
 * Validate positive finite monetary values in INR. Returns null for missing/invalid/NaN/negative prices.
 */
export function sanitizePrice(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 100) / 100;
}

export function formatINR(value: unknown): string {
  const valid = sanitizePrice(value);
  if (valid === null) return 'Price check pending';
  const rounded = Number.isInteger(valid) ? valid : Math.round(valid);
  return `₹${rounded.toLocaleString('en-IN')}`;
}

/**
 * Strictly parse ISO dates or well-formed date strings.
 * Rejects relative text ("10 mins ago", "Just now") and Invalid Dates.
 */
export function parseValidDate(input: unknown): Date | null {
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input <= 0) return null;
    const d = new Date(input);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Reject vague or relative strings that cannot anchor a historical point
  if (/ago|just now|recent|today|yesterday|unknown|unavailable|n\/a/i.test(trimmed)) {
    return null;
  }

  // Require at least a 4-digit year so arbitrary strings like "123" don't parse into 1970
  if (!/\b(19|20)\d{2}\b/.test(trimmed)) {
    return null;
  }

  // Handle "DD Mon YYYY, HH:MM AM/PM IST" cleanly by replacing trailing " IST" with "+05:30"
  const normalized = trimmed.replace(/\s+IST$/i, ' +0530');
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return null;

  const year = parsed.getUTCFullYear();
  if (year < 2020 || year > 2100) return null;
  return parsed;
}

export function toIsoOrNull(input: unknown): string | null {
  const d = parseValidDate(input);
  return d ? d.toISOString() : null;
}

export function formatObservationDate(input: unknown): string {
  const d = parseValidDate(input);
  if (!d) return 'Date unavailable';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Only calculates verified discounts when BOTH price and MRP are positive, finite, and MRP > price.
 */
export function computeVerifiedDiscount(
  priceInput: unknown,
  mrpInput: unknown
): { amount: number; percent: number } | null {
  const price = sanitizePrice(priceInput);
  const mrp = sanitizePrice(mrpInput);
  if (price === null || mrp === null || mrp <= price) {
    return null;
  }
  const amount = Math.round(mrp - price);
  const percent = Math.round(((mrp - price) / mrp) * 100);
  if (amount <= 0 || percent <= 0 || percent >= 100) return null;
  return { amount, percent };
}

export interface ParsedQuantity {
  amount: number;
  unit: 'g' | 'ml';
  raw: string;
}

export function parseQuantityUnit(quantity: unknown): ParsedQuantity | null {
  if (typeof quantity !== 'string') return null;
  const match = quantity.trim().match(/(\d+(?:\.\d+)?)\s*(ml|g|gm|grams?)\b/i);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const rawUnit = match[2].toLowerCase();
  const unit: 'g' | 'ml' = rawUnit.startsWith('g') ? 'g' : 'ml';
  return { amount, unit, raw: `${amount} ${unit}` };
}

export function computePricePerUnit(
  priceInput: unknown,
  quantityInput: unknown
): { perUnit: number; unit: 'g' | 'ml'; formatted: string } | null {
  const price = sanitizePrice(priceInput);
  const qty = parseQuantityUnit(quantityInput);
  if (price === null || !qty) return null;
  const perUnit = Math.round((price / qty.amount) * 100) / 100;
  return {
    perUnit,
    unit: qty.unit,
    formatted: `₹${perUnit.toFixed(2)} / ${qty.unit}`,
  };
}

export function sanitizeExternalUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function normalizeAvailability(
  inStock: unknown,
  stockStatus?: unknown
): { status: AvailabilityStatus; label: string } {
  if (typeof stockStatus === 'string') {
    const lower = stockStatus.trim().toLowerCase();
    if (lower.includes('out of stock')) return { status: 'out_of_stock', label: 'Out of Stock' };
    if (lower.includes('limited')) return { status: 'limited_stock', label: 'Limited Stock' };
    if (lower.includes('in stock')) return { status: 'in_stock', label: 'In Stock' };
    if (lower.includes('unknown') || lower.includes('unavailable')) {
      return { status: 'unknown', label: 'Availability unknown' };
    }
  }
  if (inStock === true) return { status: 'in_stock', label: 'In Stock' };
  if (inStock === false) return { status: 'out_of_stock', label: 'Out of Stock' };
  return { status: 'unknown', label: 'Availability unknown' };
}

export function classifySourceType(raw?: string): {
  sourceType: ObservationSourceType;
  verificationStatus: VerificationStatus;
  label: string;
} {
  switch (raw) {
    case 'live':
    case 'verified_live':
    case 'verified_retailer':
      return {
        sourceType: 'verified_retailer',
        verificationStatus: 'verified',
        label: 'Verified retailer observation',
      };
    case 'discovery':
      return {
        sourceType: 'unknown',
        verificationStatus: 'unverified',
        label: 'Search-index discovery · not verified',
      };
    case 'cached':
    case 'partner_feed':
    case 'imported_historical':
      return {
        sourceType: 'imported_historical',
        verificationStatus: 'imported',
        label: 'Imported historical observation',
      };
    case 'user_entered':
      return {
        sourceType: 'user_entered',
        verificationStatus: 'self_reported',
        label: 'User-entered price',
      };
    case 'demo':
    case 'manually_curated':
    case 'sample_demo':
      return {
        sourceType: 'sample_demo',
        verificationStatus: 'sample',
        label: 'Sample catalogue baseline',
      };
    default:
      return {
        sourceType: 'unknown',
        verificationStatus: 'unverified',
        label: 'Unknown source',
      };
  }
}

export function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isDirectProductUrl(url: string | null): boolean {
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
      '1mg.com': /^\/otc\/[^/]+-otc\d+\/?$/,
      'flipkart.com': /\/p\/itm[a-z0-9]+/,
    };
    const retailer = Object.keys(paths).find(domain => host === domain || host.endsWith('.' + domain));
    if (retailer) return paths[retailer].test(path);
    return /^\/products?\/[^/]+\/?$/.test(path) || /^\/marketplace\/product\/[^/]+\/?$/.test(path);
  } catch { return false; }
}
export function extractGtinFromProduct(product: Product): string | undefined {
  if (product.barcode && isValidGtin(product.barcode.trim())) {
    return product.barcode.trim();
  }
  if (product.officialUrl) {
    const match = product.officialUrl.match(/\b(\d{13}|\d{12}|\d{8})\b/);
    if (match && isValidGtin(match[1])) return match[1];
  }
  return undefined;
}

/** Validate supported GTIN lengths and their GS1 modulo-10 check digit. */
export function isValidGtin(value: string): boolean {
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(value)) return false;
  const digits = [...value].map(Number);
  const checkDigit = digits.pop()!;
  const sum = digits.reverse().reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === checkDigit;
}

/** Trim presentation separators, reject other characters, and validate checksum. */
export function parseGtinInput(raw: string): string | undefined {
  const value = raw.trim();
  if (!/^[\d\s-]+$/.test(value)) return undefined;
  const digits = value.replace(/[\s-]/g, '');
  return isValidGtin(digits) ? digits : undefined;
}

/** UPC-A and its EAN-13 representation (one leading zero) identify the same GTIN. */
export function normalizeGtinForMatch(value: string): string | undefined {
  if (!isValidGtin(value)) return undefined;
  return value.padStart(14, '0');
}

export function isOfferSearchFallback(offer: RetailerOffer): boolean {
  const safe = sanitizeExternalUrl(offer.purchaseUrl);
  return !isDirectProductUrl(safe);
}

export function isVerifiedRetailerObservation(offer: RetailerOffer): boolean {
  const checked = parseValidDate(offer.lastUpdated)?.getTime();
  // A verified quote is fresh for at most 24 hours; timestamps over one minute ahead are rejected.
  const fresh = checked !== undefined && checked <= Date.now() + 60000 && Date.now() - checked <= 24 * 60 * 60 * 1000;
  return Boolean(
    fresh &&
    plausibleQuote(offer) &&
    offer.matchClassification === 'verified_match' &&
    offer.verificationStatus === 'verified_live' && offer.sourceType === 'verified_live' &&
    (offer.evidence === 'retailer_api' || offer.evidence === 'product_page') &&
    offer.storeName.trim() &&
    isDirectProductUrl(sanitizeExternalUrl(offer.purchaseUrl))
  );
}

export function preferRetailerObservation(previous: RetailerOffer | undefined, next: RetailerOffer): RetailerOffer {
  if (previous && isPublicVerifiedOffer(previous) && !isVerifiedRetailerObservation(next) && !isPublicVerifiedOffer(next)) return previous;
  if (!previous || !isVerifiedRetailerObservation(previous)) return next;
  if (!isVerifiedRetailerObservation(next)) return previous;
  if (previous.purchaseUrl === next.purchaseUrl && previous.evidence !== next.evidence) {
    if (previous.evidence === 'retailer_api') return previous;
    if (next.evidence === 'retailer_api') return next;
  }
  return Date.parse(next.lastUpdated!) >= Date.parse(previous.lastUpdated!) ? next : previous;
}

export function isVerifiedLiveOffer(offer: RetailerOffer): boolean {
  return offer.inStock === true && isVerifiedRetailerObservation(offer);
}

export function acceptedPriceRows(offers: RetailerOffer[]): RetailerOffer[] {
  return plausibleQuotes(offers.filter(o => o.sourceType !== 'demo' && o.matchClassification !== 'incompatible_mismatch' && isDirectProductUrl(o.purchaseUrl)), o => o.storeId);
}

export function historicalOffer(offers: RetailerOffer[]): RetailerOffer | undefined {
  return acceptedPriceRows(offers).filter(o => o.sourceType === 'cached' && parseValidDate(o.lastUpdated)
    && (o.verificationStatus === 'imported_historical' || o.evidence)).sort((a,b) => a.price - b.price)[0];
}

/** Lowest usable catalogue quote; presentation must label this as a baseline, never live. */
export function catalogueBaselineOffer(offers: RetailerOffer[]): RetailerOffer | undefined {
  return offers
    .filter(o => o.sourceType === 'demo' && sanitizePrice(o.price) !== null)
    .sort((a, b) => a.price - b.price)[0];
}

export function possiblePrice(offers: RetailerOffer[], quantity: string): RetailerOffer | undefined {
  const expected = parseQuantityUnit(quantity);
  if (!expected) return;
  return acceptedPriceRows(offers).filter(o => {
    const size = parseQuantityUnit(o.variant);
    const age = Date.now() - Date.parse(o.lastUpdated || '');
    return o.sourceType === 'cached' && o.matchClassification === 'possible_match'
      && (o.verificationStatus === 'cached_live' || o.verificationStatus === 'imported_historical')
      && age >= -60000 && age <= 30 * 86400000
      && size?.amount === expected.amount && size.unit === expected.unit;
  }).sort((a,b) => a.price - b.price)[0];
}

export function historicalLabel(offer: RetailerOffer): string {
  return [offer.matchClassification === 'possible_match' ? 'Possible match · Last checked' : 'Last checked', formatObservationDate(offer.lastUpdated)].join(' · ');
}

export function getVerifiedLowestOffer(offers: RetailerOffer[]): RetailerOffer | undefined {
  return acceptedPriceRows(offers)
    .filter(isVerifiedLiveOffer)
    .sort((a, b) => a.price - b.price)[0];
}

/**
 * Public-catalogue eligibility for a once-verified exact-variant offer.
 * Unlike isVerifiedLiveOffer (24h, backs the "Verified live price" claim),
 * a stale-but-verified snapshot offer stays public for up to 30 days and
 * must be labelled with its last-checked time, never as live. Exact
 * variant, in-stock, MRP >= price, direct product URL and product-page /
 * retailer-API evidence are still mandatory; demo or possible-match rows
 * never qualify.
 */
export function isPublicVerifiedOffer(offer: RetailerOffer): boolean {
  const checked = parseValidDate(offer.lastUpdated)?.getTime();
  const withinWindow = checked !== undefined
    && checked <= Date.now() + 60000
    && Date.now() - checked <= 30 * 24 * 60 * 60 * 1000;
  const mrp = sanitizePrice(offer.originalPrice);
  const price = sanitizePrice(offer.price);
  return Boolean(
    withinWindow
    && offer.inStock === true
    && offer.matchClassification === 'verified_match'
    && (offer.evidence === 'retailer_api' || offer.evidence === 'product_page')
    && (offer.sourceType === 'verified_live' || offer.sourceType === 'cached')
    && (offer.verificationStatus === 'verified_live' || offer.verificationStatus === 'imported_historical')
    && Boolean(offer.variant)
    && price !== null && mrp !== null && mrp >= price
    && offer.storeName.trim()
    && isDirectProductUrl(sanitizeExternalUrl(offer.purchaseUrl))
  );
}

export function getPublicVerifiedOffer(offers: RetailerOffer[]): RetailerOffer | undefined {
  return acceptedPriceRows(offers)
    .filter(isPublicVerifiedOffer)
    .sort((a, b) => a.price - b.price)[0];
}

export function verifiedOfferTotal(offer: RetailerOffer): number | null {
  if (!isVerifiedLiveOffer(offer)) return null;
  const price = sanitizePrice(offer.price);
  if (price === null) return null;
  if (offer.shippingFee === null || offer.isShippingDisclosed === false) return null;
  const total = sanitizePrice(offer.totalCost);
  if (total !== null) return total;
  return Math.max(0, price + (offer.shippingFee ?? 0) - (offer.couponDiscount ?? 0));
}

