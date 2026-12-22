export interface LocalPriceAlert {
  id: string;
  productId: string;
  productName: string;
  brand: string;
  image: string;
  targetPrice: number;
  updatedAt: string;
  lastPrice?: number | null;
}

export const PRICE_ALERTS_KEY = 'pricewise_beauty_price_alerts';
export const PRICE_ALERTS_EVENT = 'pricewise:alerts-updated';

export function readPriceAlerts(): LocalPriceAlert[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(PRICE_ALERTS_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((alert): alert is LocalPriceAlert =>
      alert !== null &&
      typeof alert === 'object' &&
      typeof alert.id === 'string' &&
      typeof alert.productId === 'string' &&
      typeof alert.productName === 'string' &&
      typeof alert.brand === 'string' &&
      typeof alert.image === 'string' &&
      typeof alert.targetPrice === 'number' &&
      Number.isFinite(alert.targetPrice) &&
      alert.targetPrice > 0 &&
      typeof alert.updatedAt === 'string'
    );
  } catch {
    return [];
  }
}

export function writePriceAlerts(alerts: LocalPriceAlert[]) {
  try {
    localStorage.setItem(PRICE_ALERTS_KEY, JSON.stringify(alerts));
    window.dispatchEvent(new Event(PRICE_ALERTS_EVENT));
  } catch {
    // The alert remains usable in memory for this interaction if storage is unavailable.
  }
}

export function savePriceAlert(alert: LocalPriceAlert) {
  const alerts = readPriceAlerts();
  writePriceAlerts([alert, ...alerts.filter((item) => item.productId !== alert.productId)]);
}

export function removePriceAlert(productId: string) {
  writePriceAlerts(readPriceAlerts().filter((item) => item.productId !== productId));
}
