import type { RetailerOffer } from '../types';

export interface FakeDiscountSignal {
  kind: 'inflated_mrp' | 'mrp_above_peers';
  retailer: string;
  sellingPrice: number;
  mrp: number;
  peerPrice: number;
  peerRetailers: string[];
  explanation: string;
}

/**
 * Heuristic cross-retailer comparison only. It does not use or imply price history.
 * Requires two other retailers so a single listing can never be called suspicious.
 */
export function detectFakeDiscount(offers: RetailerOffer[]): FakeDiscountSignal | null {
  const usable = offers.filter((offer) =>
    Number.isFinite(offer.price) && offer.price > 0 &&
    Number.isFinite(offer.originalPrice) && (offer.originalPrice ?? 0) > offer.price
  );

  for (const offer of usable) {
    const peers = offers.filter((peer) =>
      peer.storeId !== offer.storeId &&
      Number.isFinite(peer.price) && peer.price > 0 &&
      peer.matchClassification !== 'incompatible_mismatch'
    );
    if (peers.length < 2) continue;
    const peerPrices = peers.map((peer) => peer.price).sort((a, b) => a - b);
    const median = peerPrices.length % 2
      ? peerPrices[(peerPrices.length - 1) / 2]
      : (peerPrices[peerPrices.length / 2 - 1] + peerPrices[peerPrices.length / 2]) / 2;
    const mrp = offer.originalPrice!;
    const sellingPrice = offer.price;
    const peerMrps = peers.map((peer) => peer.originalPrice && peer.originalPrice > 0 ? peer.originalPrice : peer.price);
    const mrpAboveEveryPeer = mrp >= Math.max(...peerMrps) * 1.15;
    const inflated = mrp >= median * 1.25 && sellingPrice <= median * 1.1;
    if (!mrpAboveEveryPeer && !inflated) continue;

    const peerRetailers = peers.map((peer) => peer.storeName);
    const kind = inflated ? 'inflated_mrp' : 'mrp_above_peers';
    return {
      kind,
      retailer: offer.storeName,
      sellingPrice,
      mrp,
      peerPrice: median,
      peerRetailers,
      explanation: inflated
        ? `${offer.storeName} lists ${formatMoney(sellingPrice)} against MRP ${formatMoney(mrp)}; ${peerRetailers.join(', ')} list around ${formatMoney(median)}.`
        : `${offer.storeName} lists MRP ${formatMoney(mrp)}, well above other retailer price references (highest ${formatMoney(Math.max(...peerMrps))}).`,
    };
  }
  return null;
}

function formatMoney(value: number): string {
  return `₹${Math.round(value).toLocaleString('en-IN')}`;
}
