import { useEffect, useState } from 'react';
import { canWishlistProduct } from '../context/wishlistContextValue';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Heart } from 'lucide-react';
import { acceptedPriceRows, possiblePrice, formatINR, computeVerifiedDiscount, getPublicVerifiedOffer, formatObservationDate, getVerifiedLowestOffer } from '../lib/validation';
import { isComparableVariant } from '../lib/productComparison';
import { ProductImage } from './ProductImage';
import { ReferencePrice } from './ReferencePrice';
import type { Product } from '../types';
import { PRICE_ALERTS_EVENT, readPriceAlerts } from '../utils/priceAlerts';

interface ProductCardProps {
  product: Product;
  saved: boolean;
  onSave: (id: string) => void;
  searchQuery?: string;
  onOpen?: (product: Product) => void;
}

export function ProductCard({ product, saved, onSave, searchQuery, onOpen }: ProductCardProps) {
  const [targetPrice, setTargetPrice] = useState<number | undefined>(() => readPriceAlerts().find((alert) => alert.productId === product.id)?.targetPrice);
  useEffect(() => {
    const refresh = () => setTargetPrice(readPriceAlerts().find((alert) => alert.productId === product.id)?.targetPrice);
    window.addEventListener(PRICE_ALERTS_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => { window.removeEventListener(PRICE_ALERTS_EVENT, refresh); window.removeEventListener('storage', refresh); };
  }, [product.id]);
  const [failed, setFailed] = useState('');
  if (!product.image || failed === product.image) return null;
  const compatible = product.storeOffers.filter(row => row.matchClassification !== 'verified_match'
    || isComparableVariant(row, product.quantity));
  const listings = acceptedPriceRows(compatible)
    .filter(row => getPublicVerifiedOffer([row]) || possiblePrice([row], product.quantity))
    .sort((a,b) => Number(!!getVerifiedLowestOffer([b])) - Number(!!getVerifiedLowestOffer([a])) || a.price - b.price);
  const stores = new Map<string, typeof listings[number]>();
  for (const row of listings) {
    const host = new URL(row.purchaseUrl!).hostname.replace(/^www\./, '');
    if (!stores.has(host)) stores.set(host, row);
  }
  const live = getVerifiedLowestOffer(compatible);
  const best = live ?? getPublicVerifiedOffer(compatible);
  const discount = computeVerifiedDiscount(best?.price, best?.originalPrice);
  const route = product.slug || product.id;
  const query = searchQuery === undefined ? '' : `?q=${encodeURIComponent(product.brand + ' ' + product.name)}`;
  return (
    <article className="pw-edit-card">
      {canWishlistProduct(product.id) && <button className="pw-save" onClick={() => onSave(product.id)} aria-label={`Save ${product.name}`} aria-pressed={saved}>
        <Heart size={18} fill={saved ? 'currentColor' : 'none'} />
      </button>}
      <Link to={`/product/${route}${query}`} state={{ product, fromDiscovery: true, searchQuery }} onClick={() => onOpen?.(product)}>
        <div className="pw-edit-image"><ProductImage onError={() => setFailed(product.image)} src={product.image} alt={product.name} />
          {targetPrice !== undefined && <span className="absolute left-3 top-3 rounded-full bg-espresso/85 px-2.5 py-1 text-[10px] font-semibold text-ivory shadow-sm">{product.price > 0 && product.price <= targetPrice ? 'Target met · indicative' : `Alert · ${formatINR(targetPrice)}`}</span>}
        </div>
        <div className="pw-edit-copy">
          <div className="card-meta"><p className="pw-eyebrow">{product.brand}</p><span>{product.quantity}</span></div>
          <h3>{product.name}</h3>
          <div className="card-offer">
            <div>{best ? <>
              <span className="pw-best">{live ? 'Best Price' : `Last checked · ${formatObservationDate(best.lastUpdated)}`}</span>
              <p><strong className="price-numeric">{formatINR(best.price)}</strong> · {best.storeName} {discount && <small className="discount">−{discount.percent}%</small>}</p>
            </> : <ReferencePrice product={product} />}</div>
            <span className="card-arrow" aria-label="View offers"><ArrowUpRight size={19} /></span>
          </div>
        </div>
      </Link>
      <div className="px-4 pb-3 text-xs leading-relaxed">
        {[...stores].slice(0, 3).map(([host, offer]) => (
          <a key={host} className="block hover:underline" href={offer.purchaseUrl!} target="_blank" rel="noopener noreferrer">
            {stores.size === 1 ? <>Visit {offer.storeName} ↗</> : <>
              {offer.storeName} · {formatINR(offer.price)} ↗
              <small className="block">
                {getVerifiedLowestOffer([offer]) ? 'Verified live' : offer.matchClassification === 'possible_match' ? 'Possible match' : 'Cached'}
                {' · Last checked '}{formatObservationDate(offer.lastUpdated)}
              </small>
            </>}
          </a>
        ))}
        {stores.size < 3 && <small>Fewer than 3 retailers reported a price for this variant.</small>}
      </div>
    </article>
  );
}
