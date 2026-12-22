import type { RetailerOffer } from '../types';
import { classifySourceType, isVerifiedRetailerObservation, parseQuantityUnit } from './validation';

export function isComparableVariant(offer: RetailerOffer, requestedVariant: string): boolean {
  if (offer.matchClassification !== 'verified_match') return false;
  if (!offer.variant) return true;
  const offeredSize = parseQuantityUnit(offer.variant);
  const requestedSize = parseQuantityUnit(requestedVariant);
  if (offeredSize && requestedSize) return offeredSize.amount === requestedSize.amount && offeredSize.unit === requestedSize.unit;
  return normalizeVariant(offer.variant) === normalizeVariant(requestedVariant);
}

function normalizeVariant(value: string): string {
  return value.toLowerCase().replace(/\s+/g, '').trim();
}

export function sortOffersCheapestFirst<T extends { price: number }>(offers: T[]): T[] {
  return [...offers].sort((a, b) => a.price - b.price);
}

export function retailerSourceLabel(offer: RetailerOffer): string {
  if (isVerifiedRetailerObservation(offer)) return 'Verified retailer observation';
  if (offer.sourceType === 'verified_live' || offer.sourceType === 'live') {
    return 'Retailer listing · not verified';
  }
  return classifySourceType(offer.sourceType === 'manually_curated' ? 'user_entered' : offer.sourceType).label;
}
