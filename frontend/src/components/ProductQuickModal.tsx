import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, CheckCircle2, ExternalLink, Heart, Star, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useWishlistState } from '@/context/contextObjects';
import {
  formatINR,
  getProductPath,
  getSortedOffers,
  getVerifiedDiscountPercent,
} from '@/services/catalogService';
import type { Product } from '@/types';

interface ProductQuickModalProps {
  product: Product | null;
  onClose: () => void;
}

export function ProductQuickModal({ product, onClose }: ProductQuickModalProps) {
  const { isWishlisted, toggleWishlist } = useWishlistState();

  return (
    <AnimatePresence>
      {product && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#242124]/55 p-4 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={product.name}
            className="relative grid max-h-[90vh] w-full max-w-3xl grid-cols-1 overflow-y-auto rounded-[28px] border border-[#49353D]/15 bg-[#FFFCFA] shadow-2xl md:grid-cols-12"
            initial={{ opacity: 0, y: 20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.25 }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close product modal"
              className="absolute right-4 top-4 z-10 rounded-full bg-[#FFFCFA]/90 p-2 text-[#242124] shadow-sm transition hover:bg-[#E5D7D3]"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex items-center justify-center bg-[#F5F0EB] p-8 md:col-span-5">
              <img
                src={product.image}
                alt={product.name}
                className="max-h-72 w-full object-contain"
              />
            </div>

            <div className="flex flex-col p-6 sm:p-8 md:col-span-7">
              <div className="flex items-center justify-between gap-3 pr-8">
                <span className="text-xs font-semibold tracking-[0.16em] text-[#49353D] uppercase">
                  {product.brand} · {product.quantity}
                </span>
                {typeof product.rating === 'number' && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium tabular-nums">
                    <Star className="h-3.5 w-3.5 fill-[#49353D] text-[#49353D]" />
                    {product.rating.toFixed(1)}
                  </span>
                )}
              </div>

              <h3 className="font-editorial mt-2 text-3xl font-medium text-[#242124]">
                {product.name}
              </h3>
              <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-[#242124]/75">
                {product.description}
              </p>

              {/* Verified Offers */}
              <div className="mt-5 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold tracking-wider text-[#49353D] uppercase">
                  <span>Verified Merchant Offers</span>
                  {getVerifiedDiscountPercent(product) !== null && (
                    <span>Up to {getVerifiedDiscountPercent(product)}% OFF</span>
                  )}
                </div>

                {getSortedOffers(product).map((offer, idx) => (
                  <a
                    key={offer.storeId}
                    href={offer.purchaseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`flex items-center justify-between rounded-2xl border px-4 py-2.5 text-sm transition ${
                      idx === 0
                        ? 'border-[#49353D]/30 bg-[#E5D7D3]/35'
                        : 'border-[#49353D]/12 bg-[#F5F0EB]/50 hover:border-[#49353D]/30'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {idx === 0 && <CheckCircle2 className="h-4 w-4 text-[#49353D]" />}
                      <span className="font-medium text-[#242124]">{offer.storeName}</span>
                      {!offer.inStock && (
                        <span className="text-[11px] text-[#242124]/50">(Out of stock)</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#242124] tabular-nums">
                        {formatINR(offer.price)}
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 text-[#49353D]" />
                    </div>
                  </a>
                ))}
              </div>

              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  to={getProductPath(product)}
                  onClick={onClose}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#49353D] px-5 py-3 text-xs font-semibold tracking-wide text-[#FFFCFA] transition hover:opacity-95"
                >
                  Full Price Comparison
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
                <button
                  type="button"
                  onClick={() => toggleWishlist(product.id)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#49353D]/25 px-4 py-3 text-xs font-semibold text-[#242124] transition hover:bg-[#E5D7D3]/50"
                >
                  <Heart
                    className={`h-4 w-4 ${isWishlisted(product.id) ? 'fill-[#49353D] text-[#49353D]' : ''}`}
                  />
                  {isWishlisted(product.id) ? 'Saved' : 'Save'}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
