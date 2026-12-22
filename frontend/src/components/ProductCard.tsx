import { useEffect, useState } from 'react';
import { canWishlistProduct } from '../context/wishlistContextValue';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Heart } from 'lucide-react';
import { formatINR, historicalOffer, historicalLabel, catalogueBaselineOffer, computeVerifiedDiscount, getVerifiedLowestOffer } from '../lib/validation';
import { ProductImage } from './ProductImage';
import type { Product } from '../types';
import { PRICE_ALERTS_EVENT, readPriceAlerts } from '../utils/priceAlerts';
import { detectFakeDiscount } from '../lib/fakeDiscountDetector';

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
  const best = getVerifiedLowestOffer(product.storeOffers);
  const cached = historicalOffer(product.storeOffers);
  const baseline = catalogueBaselineOffer(product.storeOffers);
  const discount = computeVerifiedDiscount(best?.price, best?.originalPrice);
  const discountWarning = detectFakeDiscount(product.storeOffers);
  const route = product.slug || product.id;
  const query = searchQuery === undefined ? '' : `?q=${encodeURIComponent(product.brand + ' ' + product.name)}`;
  return (
    <article className="pw-edit-card">
      {canWishlistProduct(product.id) && <button className="pw-save" onClick={() => onSave(product.id)} aria-label={`Save ${product.name}`} aria-pressed={saved}>
        <Heart size={18} fill={saved ? 'currentColor' : 'none'} />
      </button>}
      <Link to={`/product/${route}${query}`} state={{ product, fromDiscovery: true, searchQuery }} onClick={() => onOpen?.(product)}>
        <div className="pw-edit-image"><ProductImage src={product.image} alt={product.name} />
          {targetPrice !== undefined && <span className="absolute left-3 top-3 rounded-full bg-espresso/85 px-2.5 py-1 text-[10px] font-semibold text-ivory shadow-sm">{product.price > 0 && product.price <= targetPrice ? 'Target met · indicative' : `Alert · ${formatINR(targetPrice)}`}</span>}
        </div>
        <div className="pw-edit-copy">
          <div className="card-meta"><p className="pw-eyebrow">{product.brand}</p><span>{product.quantity}</span></div>
          <h3>{product.name}</h3>
          <div className="card-offer">
            <div>{best ? <>
              <span className="pw-best">Best Price</span>
              <p><strong>{formatINR(best.price)}</strong> · {best.storeName} {discount && <small className="discount">−{discount.percent}%</small>}</p>
            </> : cached ? <><span>{historicalLabel(cached)}</span><p>{formatINR(cached.price)} · {cached.storeName}</p></> : baseline ? <><span>Catalogue baseline · demo</span><p><strong>{formatINR(baseline.price)}</strong> · {baseline.storeName}</p></> : (product.cataloguePrice ?? product.price) > 0 ? <><span>Catalogue baseline</span><p><strong>{formatINR(product.cataloguePrice ?? product.price)}</strong></p></> : <><span>Price unavailable</span><p>No usable catalogue price</p></>}</div>
            <span className="card-arrow" aria-label="View offers"><ArrowUpRight size={19} /></span>
          </div>
          {discountWarning && <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[10px] leading-4 text-amber-950" title={discountWarning.explanation}>
            <strong>{discountWarning.kind === 'inflated_mrp' ? 'Discount looks inflated' : 'MRP higher than other stores'}</strong>
            <span className="block">{discountWarning.explanation} Catalogue retailer comparison; not live-verified.</span>
          </p>}
        </div>
      </Link>
    </article>
  );
}
