import { motion } from 'motion/react';
import { ArrowUpRight, Eye, Heart, Star, TrendingDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useWishlistState } from '@/context/contextObjects';
import {
  formatINR,
  getLowestOffer,
  getProductPath,
  getSortedOffers,
  getVerifiedDiscountPercent,
} from '@/services/catalogService';
import type { Product } from '@/types';

interface ProductCardProps {
  product: Product;
  index?: number;
  onQuickView?: (product: Product) => void;
}

export function ProductCard({ product, index = 0, onQuickView }: ProductCardProps) {
  const { isWishlisted, toggleWishlist } = useWishlistState();
  const saved = isWishlisted(product.id);
  const offers = getSortedOffers(product);
  const lowestOffer = getLowestOffer(product);
  const lowestPrice = lowestOffer?.price ?? product.price;
  const discountPercent = getVerifiedDiscountPercent(product);
  const otherOffers = offers.slice(1, 3);
  const productUrl = getProductPath(product);

  const history = product.priceHistory ?? [];
  const hasHistory = history.length >= 2;
  const minHistoryPrice = hasHistory ? Math.min(...history.map((h) => h.price)) : null;

  return (
    <motion.article
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.45, delay: Math.min(index * 0.05, 0.25) }}
      className="group flex flex-col overflow-hidden rounded-[24px] border border-[#49353D]/12 bg-[#FFFCFA] transition-shadow duration-300 hover:shadow-[0_20px_50px_-24px_rgba(36,33,36,0.18)]"
    >
      {/* Image Stage */}
      <div className="relative aspect-[4/4.3] overflow-hidden bg-[#F5F0EB]">
        <Link to={productUrl} className="block h-full w-full">
          <motion.img
            src={product.image}
            alt={`${product.brand} ${product.name}`}
            loading="lazy"
            className="h-full w-full object-contain p-6 transition-transform duration-500 ease-out group-hover:scale-105"
          />
        </Link>

        {/* Top Badges */}
        <div className="pointer-events-none absolute left-3.5 top-3.5 flex flex-wrap gap-1.5">
          {discountPercent !== null && (
            <span className="rounded-full bg-[#49353D] px-2.5 py-1 text-[11px] font-semibold text-[#FFFCFA] tabular-nums">
              {discountPercent}% OFF
            </span>
          )}
          {product.dealTag && discountPercent === null && (
            <span className="rounded-full bg-[#E5D7D3] px-2.5 py-1 text-[11px] font-medium text-[#242124]">
              {product.dealTag}
            </span>
          )}
        </div>

        {/* Wishlist & Quick View */}
        <div className="absolute right-3.5 top-3.5 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => toggleWishlist(product.id)}
            aria-label={saved ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
            aria-pressed={saved}
            className={`flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-sm transition-colors ${
              saved
                ? 'border-[#49353D] bg-[#49353D] text-[#FFFCFA]'
                : 'border-[#49353D]/15 bg-[#FFFCFA]/90 text-[#242124] hover:border-[#49353D]'
            }`}
          >
            <Heart className={`h-4 w-4 ${saved ? 'fill-current' : ''}`} />
          </button>

          {onQuickView && (
            <button
              type="button"
              onClick={() => onQuickView(product)}
              aria-label={`Quick view ${product.name}`}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#49353D]/15 bg-[#FFFCFA]/90 text-[#242124] opacity-90 backdrop-blur-sm transition hover:border-[#49353D] hover:opacity-100"
            >
              <Eye className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold tracking-[0.14em] text-[#49353D] uppercase">
            {product.brand}
          </span>
          {typeof product.rating === 'number' && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#242124]/80 tabular-nums">
              <Star className="h-3.5 w-3.5 fill-[#49353D] text-[#49353D]" />
              {product.rating.toFixed(1)}
              {typeof product.reviewCount === 'number' && (
                <span className="text-[#242124]/50">({product.reviewCount})</span>
              )}
            </span>
          )}
        </div>

        <Link to={productUrl} className="mt-1.5 block">
          <h3 className="font-editorial line-clamp-2 text-xl leading-snug font-medium text-[#242124] transition-colors group-hover:text-[#49353D]">
            {product.name}
          </h3>
        </Link>

        {/* Lowest Verified Price */}
        <div className="mt-3 flex items-baseline gap-2.5">
          <span className="text-lg font-semibold text-[#242124] tabular-nums">
            {formatINR(lowestPrice)}
          </span>
          {product.originalPrice && product.originalPrice > lowestPrice && (
            <span className="text-xs text-[#242124]/45 line-through tabular-nums">
              {formatINR(product.originalPrice)}
            </span>
          )}
          {lowestOffer && (
            <span className="ml-auto text-[11px] font-medium text-[#49353D]">
              Best at {lowestOffer.storeName}
            </span>
          )}
        </div>

        {/* Other Merchant Prices */}
        {otherOffers.length > 0 && (
          <div className="mt-3 space-y-1.5 rounded-xl bg-[#F5F0EB]/80 p-3 text-xs">
            <p className="text-[10px] font-semibold tracking-wider text-[#242124]/55 uppercase">
              Other merchant offers
            </p>
            {otherOffers.map((offer) => (
              <div key={offer.storeId} className="flex items-center justify-between text-[#242124]/80">
                <span>{offer.storeName}</span>
                <span className="font-medium tabular-nums">
                  {offer.inStock ? formatINR(offer.price) : 'Out of stock'}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Price History Trend */}
        {minHistoryPrice !== null && (
          <div className="mt-3 flex items-center gap-1.5 text-[11px] text-[#49353D]">
            <TrendingDown className="h-3.5 w-3.5" />
            <span>
              Tracked low: <strong className="tabular-nums">{formatINR(minHistoryPrice)}</strong>
            </span>
          </div>
        )}

        {/* Action */}
        <div className="mt-auto pt-4">
          <Link
            to={productUrl}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-full border border-[#49353D]/25 bg-transparent px-4 py-2.5 text-xs font-semibold tracking-wide text-[#242124] transition-colors hover:bg-[#49353D] hover:text-[#FFFCFA]"
          >
            Compare {offers.length} {offers.length === 1 ? 'Offer' : 'Offers'}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </motion.article>
  );
}
