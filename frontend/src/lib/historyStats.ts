import type { LocalPriceObservation } from '../types';
import { parseValidDate, sanitizePrice } from './validation';

export type HistoryWindowDays = 7 | 30 | 90;

export interface HistoryStats {
  windowDays: HistoryWindowDays;
  observationCount: number;
  lowestPrice: number | null;
  highestPrice: number | null;
  averagePrice: number | null;
  latestPrice: number | null;
  points: Array<{
    id: string;
    dateIso: string;
    timestampMs: number;
    price: number;
    retailer: string;
    sourceType: LocalPriceObservation['sourceType'];
  }>;
}

/**
 * Filter real stored observations by 7/30/90 days relative to referenceDate (or latest observation anchor when viewing archived snapshots),
 * never synthesizing missing data points.
 */
export function computeHistoryStats(
  observations: LocalPriceObservation[],
  windowDays: HistoryWindowDays,
  referenceDate: Date = new Date()
): HistoryStats {
  const refMs = Number.isNaN(referenceDate.getTime()) ? Date.now() : referenceDate.getTime();
  const cutoffMs = refMs - windowDays * 24 * 60 * 60 * 1000;

  const validPoints = observations
    .filter((obs) => obs.verificationStatus === 'verified' && obs.availability === 'in_stock')
    .map((obs) => {
      const price = sanitizePrice(obs.observedPrice);
      const parsed = parseValidDate(obs.observedAt);
      if (price === null || !parsed) return null;
      return {
        id: obs.id,
        dateIso: parsed.toISOString(),
        timestampMs: parsed.getTime(),
        price,
        retailer: obs.retailer,
        sourceType: obs.sourceType,
      };
    })
    .filter((pt): pt is NonNullable<typeof pt> => pt !== null && pt.timestampMs >= cutoffMs && pt.timestampMs <= refMs + 86400000)
    .sort((a, b) => a.timestampMs - b.timestampMs);

  if (validPoints.length === 0) {
    return {
      windowDays,
      observationCount: 0,
      lowestPrice: null,
      highestPrice: null,
      averagePrice: null,
      latestPrice: null,
      points: [],
    };
  }

  let lowestPrice = validPoints[0].price;
  let highestPrice = validPoints[0].price;
  let sum = 0;

  for (const pt of validPoints) {
    if (pt.price < lowestPrice) lowestPrice = pt.price;
    if (pt.price > highestPrice) highestPrice = pt.price;
    sum += pt.price;
  }

  const averagePrice = Math.round((sum / validPoints.length) * 100) / 100;
  const latestPrice = validPoints[validPoints.length - 1].price;

  return {
    windowDays,
    observationCount: validPoints.length,
    lowestPrice,
    highestPrice,
    averagePrice,
    latestPrice,
    points: validPoints,
  };
}
