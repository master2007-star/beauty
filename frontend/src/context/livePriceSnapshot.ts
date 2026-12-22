export interface LivePriceSnapshotCounts {
  totalOffers: number;
  scrapedSuccessCount: number;
  preservedCount: number;
  fallbackCount: number;
  retailerCounts: Record<string, number>;
}

export function livePriceSnapshotUrl(baseUrl: string, now = Date.now()): string {
  const cleanBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${cleanBase}data/live-prices.json?t=${Math.floor(now / 300000)}`;
}

export function isFreshSnapshot(updatedAt: unknown, now = Date.now()): boolean {
  if (typeof updatedAt !== 'string') return false;
  const timestamp = Date.parse(updatedAt);
  return Number.isFinite(timestamp) && timestamp <= now + 60_000 && now - timestamp <= 24 * 60 * 60 * 1000;
}

export function snapshotCounts(data: Record<string, unknown>): LivePriceSnapshotCounts {
  const count = (value: unknown) => Number.isInteger(value) && Number(value) >= 0 ? Number(value) : 0;
  const retailerCounts: Record<string, number> = {};
  const products = data.products && typeof data.products === 'object' ? Object.values(data.products) : [];
  for (const product of products) {
    if (!product || typeof product !== 'object' || !Array.isArray((product as { offers?: unknown }).offers)) continue;
    for (const offer of (product as { offers: unknown[] }).offers) {
      if (!offer || typeof offer !== 'object') continue;
      const retailer = String((offer as { storeId?: unknown }).storeId ?? 'unknown').toLowerCase();
      retailerCounts[retailer] = (retailerCounts[retailer] ?? 0) + 1;
    }
  }
  return {
    totalOffers: count(data.totalOffers),
    scrapedSuccessCount: count(data.scrapedSuccessCount),
    preservedCount: count(data.preservedCount),
    fallbackCount: count(data.fallbackCount),
    retailerCounts,
  };
}

export function snapshotFailureLabel(): string {
  return 'Price feed unavailable — catalogue baseline only; retailer prices could not be refreshed.';
}
