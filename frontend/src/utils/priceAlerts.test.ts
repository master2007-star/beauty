import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PRICE_ALERTS_KEY,
  PRICE_ALERTS_EVENT,
  readPriceAlerts,
  removePriceAlert,
  savePriceAlert,
} from './priceAlerts';

const alert = {
  id: 'product-1',
  productId: 'product-1',
  productName: 'Serum',
  brand: 'Example',
  image: '/images/serum.webp',
  targetPrice: 900,
  lastPrice: 1000,
  updatedAt: '2026-12-22T00:00:00.000Z',
};

afterEach(() => localStorage.removeItem(PRICE_ALERTS_KEY));

describe('local price alerts', () => {
  it('saves and updates one target per product', () => {
    savePriceAlert(alert);
    savePriceAlert({ ...alert, targetPrice: 850 });

    expect(readPriceAlerts()).toEqual([{ ...alert, targetPrice: 850 }]);
  });

  it('ignores malformed stored records', () => {
    localStorage.setItem(PRICE_ALERTS_KEY, JSON.stringify([alert, { productId: 'bad' }]));

    expect(readPriceAlerts()).toEqual([alert]);
  });

  it('removes a product alert and dispatches the update event', () => {
    savePriceAlert(alert);
    const listener = vi.fn();
    window.addEventListener(PRICE_ALERTS_EVENT, listener);

    removePriceAlert(alert.productId);

    expect(readPriceAlerts()).toEqual([]);
    expect(listener).toHaveBeenCalledOnce();
    window.removeEventListener(PRICE_ALERTS_EVENT, listener);
  });
});
