import { describe, expect, it } from 'vitest';
import { PRODUCTS_DATA } from '../../data/products';
import type { LocalPriceObservation } from '../../types';
import { RuleBasedBeautyAssistant } from '../assistant';
import {
  addUserPriceObservation,
  db,
  ensureLocalDatabaseSeeded,
  getLocalWishlistRecords,
  getProductObservations,
  removeLocalWishlistRecord,
  upsertLocalWishlistRecord,
} from '../db';
import { computeHistoryStats } from '../historyStats';

describe('historyStats.ts — 7D / 30D / 90D Calculations & Empty State', () => {
  const sampleObs: LocalPriceObservation[] = [
    {
      id: '1',
      productId: 'prod-06',
      retailer: 'Nykaa',
      observedPrice: 495,
      currency: 'INR',
      observedAt: '2026-08-10T00:00:00.000Z',
      sourceType: 'verified_retailer',
      verificationStatus: 'verified',
      availability: 'in_stock',
    },
    {
      id: '2',
      productId: 'prod-06',
      retailer: 'Amazon India',
      observedPrice: 410,
      currency: 'INR',
      observedAt: '2026-10-15T00:00:00.000Z',
      sourceType: 'verified_retailer',
      verificationStatus: 'verified',
      availability: 'in_stock',
    },
    {
      id: '3',
      productId: 'prod-06',
      retailer: 'Nykaa',
      observedPrice: 385,
      currency: 'INR',
      observedAt: '2026-10-30T00:00:00.000Z',
      sourceType: 'verified_retailer',
      verificationStatus: 'verified',
      availability: 'in_stock',
    },
    {
      id: 'invalid-ts',
      productId: 'prod-06',
      retailer: 'Nykaa',
      observedPrice: 100,
      currency: 'INR',
      observedAt: null,
      sourceType: 'unknown',
      verificationStatus: 'unverified',
      availability: 'unknown',
    },
  ];

  it('computes lowest, highest, and average strictly from valid observations inside window', () => {
    const ref = new Date('2026-11-01T00:00:00.000Z');

    const stats7 = computeHistoryStats(sampleObs, 7, ref);
    expect(stats7.observationCount).toBe(1);
    expect(stats7.lowestPrice).toBe(385);
    expect(stats7.highestPrice).toBe(385);
    expect(stats7.averagePrice).toBe(385);

    const stats30 = computeHistoryStats(sampleObs, 30, ref);
    expect(stats30.observationCount).toBe(2);
    expect(stats30.lowestPrice).toBe(385);
    expect(stats30.highestPrice).toBe(410);
    expect(stats30.averagePrice).toBe(397.5);

    const stats90 = computeHistoryStats(sampleObs, 90, ref);
    expect(stats90.observationCount).toBe(3);
    expect(stats90.lowestPrice).toBe(385);
    expect(stats90.highestPrice).toBe(495);
    expect(stats90.averagePrice).toBe(430);
  });

  it('excludes unverified and out-of-stock observations from history claims', () => {
    const stats = computeHistoryStats([
      ...sampleObs,
      { id: 'cheap-unverified', productId: 'prod-06', retailer: 'Flipkart', observedPrice: 199, currency: 'INR', observedAt: '2026-10-31T00:00:00.000Z', sourceType: 'imported_historical', verificationStatus: 'imported', availability: 'in_stock' },
      { id: 'cheap-oos', productId: 'prod-06', retailer: 'Myntra', observedPrice: 249, currency: 'INR', observedAt: '2026-10-31T00:00:00.000Z', sourceType: 'verified_retailer', verificationStatus: 'verified', availability: 'out_of_stock' },
    ], 90, new Date('2026-11-01T00:00:00.000Z'));
    expect(stats.lowestPrice).toBe(385);
    expect(stats.observationCount).toBe(3);
  });

  it('returns clean empty state with null stats when no valid observations exist', () => {
    const empty = computeHistoryStats([], 30);
    expect(empty.observationCount).toBe(0);
    expect(empty.lowestPrice).toBeNull();
    expect(empty.highestPrice).toBeNull();
    expect(empty.averagePrice).toBeNull();
  });
});

describe('db.ts — IndexedDB Persistence via Dexie', () => {
  it('seeds catalogue & observations and persists user observations and wishlist records', async () => {
    await ensureLocalDatabaseSeeded();
    expect(await db.products.count()).toBe(PRODUCTS_DATA.length);

    const obsBefore = await getProductObservations('prod-01');
    expect(obsBefore.length).toBeGreaterThan(0);

    const addResult = await addUserPriceObservation({
      productId: 'prod-01',
      retailer: 'Nykaa',
      observedPrice: 440,
      note: 'Verified checkout cart test',
    });
    expect(addResult.success).toBe(true);

    const obsAfter = await getProductObservations('prod-01');
    expect(obsAfter.some((o) => o.observedPrice === 440 && o.sourceType === 'user_entered')).toBe(
      true
    );

    const badResult = await addUserPriceObservation({
      productId: 'prod-01',
      retailer: 'Nykaa',
      observedPrice: -50,
    });
    expect(badResult.success).toBe(false);

    await upsertLocalWishlistRecord({
      productId: 'prod-01',
      addedAt: new Date().toISOString(),
      targetPrice: 420,
      alertEnabled: true,
    });
    const wishlist = await getLocalWishlistRecords();
    expect(wishlist.some((w) => w.productId === 'prod-01' && w.targetPrice === 420)).toBe(true);

    await removeLocalWishlistRecord('prod-01');
    const afterRemove = await getLocalWishlistRecords();
    expect(afterRemove.some((w) => w.productId === 'prod-01')).toBe(false);
  });
});

describe('assistant.ts — Local Rule-Based Beauty Assistant', () => {
  it('explains metadata, identifies missing info, and clearly states non-LLM local mode', async () => {
    const assistant = new RuleBasedBeautyAssistant();
    expect(assistant.isConnectedModel).toBe(false);

    const prod01 = PRODUCTS_DATA.find((p) => p.id === 'prod-01')!;
    const missingReply = await assistant.respond('Identify missing product information', {
      products: PRODUCTS_DATA,
      focusedProduct: prod01,
    });

    expect(missingReply.mode).toBe('local_rule_based');
    expect(missingReply.intent).toBe('missing_info');
    expect(missingReply.disclosure.toLowerCase()).toContain('not connected to an external llm');
    expect(missingReply.missingFields).toContain('Barcode / GTIN unavailable');

    const ingredientReply = await assistant.respond('Explain key ingredients', {
      products: PRODUCTS_DATA,
      focusedProduct: prod01,
    });
    expect(ingredientReply.intent).toBe('ingredients');
    expect(ingredientReply.answerMarkdown).toContain('Watermelon Extract');
  });
});
