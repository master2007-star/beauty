import { describe, expect, it } from 'vitest';
import { isFreshSnapshot, livePriceSnapshotUrl, snapshotFailureLabel, snapshotCounts } from './livePriceSnapshot';

describe('live price snapshot data layer', () => {
  it('resolves the feed under local and GitHub Pages base paths', () => {
    expect(livePriceSnapshotUrl('/', 300000)).toBe('/data/live-prices.json?t=1');
    expect(livePriceSnapshotUrl('/beauty/', 300000)).toBe('/beauty/data/live-prices.json?t=1');
    expect(livePriceSnapshotUrl('/beauty', 300000)).toBe('/beauty/data/live-prices.json?t=1');
  });

  it('does not treat stale or future-dated snapshot evidence as fresh', () => {
    const now = Date.parse('2026-12-22T12:00:00.000Z');
    expect(isFreshSnapshot('2026-12-22T11:00:00.000Z', now)).toBe(true);
    expect(isFreshSnapshot('2026-12-20T12:00:00.000Z', now)).toBe(false);
    expect(isFreshSnapshot('2026-12-22T12:02:00.000Z', now)).toBe(false);
  });

  it('reports validated feed counts and labels load failure as baseline only', () => {
    expect(snapshotCounts({
      totalOffers: 2, scrapedSuccessCount: 0, preservedCount: 0, fallbackCount: 2,
      products: { a: { offers: [{ storeId: 'nykaa' }, { storeId: 'tira' }] } },
    })).toEqual({
      totalOffers: 2, scrapedSuccessCount: 0, preservedCount: 0, fallbackCount: 2,
      retailerCounts: { nykaa: 1, tira: 1 },
    });
    expect(snapshotFailureLabel()).toMatch(/catalogue baseline only/);
  });
});
