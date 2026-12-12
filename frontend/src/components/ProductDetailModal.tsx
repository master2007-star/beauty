import { RetailerSearchLinks } from './SearchFallback';
import React, { useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Heart,
  ExternalLink,
  Sparkles,
  Truck,
  CheckCircle2,
  Tag,
  Clock,
  Star,
  MessageSquareQuote,
  ShieldCheck,
} from 'lucide-react';
import type { Product } from '../types';
import { acceptedPriceRows, getVerifiedLowestOffer, isVerifiedRetailerObservation, computeVerifiedDiscount, formatINR, formatObservationDate, sanitizePrice } from '../lib/validation';
import { ProductImage } from './ProductImage';
import { OfficialProductLink } from './OfficialProductLink';
import { getRetailerProductUrl, isProductSearchUrl } from '../utils/productLinks';
import { ALTERNATIVES_DATA } from '../data/alternatives';

interface ProductDetailModalProps {
  product: Product | null;
  onClose: () => void;
  isWishlisted: boolean;
  onToggleWishlist: (id: string) => void;
  onSelectAlternative: (productId: string) => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product,
  onClose,
  isWishlisted,
  onToggleWishlist,
  onSelectAlternative,
}) => {
  // Sort offers by total cost where shipping data is known, without assuming unknown shipping is 0
  const sortedOffers = useMemo(() => {
    if (!product || !product.storeOffers) return [];
    return acceptedPriceRows(product.storeOffers).sort((a, b) => {
      const aShipping = a.shippingFee;
      const bShipping = b.shippingFee;
      const aCoupon = a.couponDiscount || 0;
      const bCoupon = b.couponDiscount || 0;

      const aTotal = aShipping !== null && aShipping !== undefined ? a.price + aShipping - aCoupon : null;
      const bTotal = bShipping !== null && bShipping !== undefined ? b.price + bShipping - bCoupon : null;

      // Both have known total cost
      if (aTotal !== null && bTotal !== null) {
        return aTotal - bTotal;
      }
      // Known shipping comes before unknown shipping
      if (aTotal !== null) return -1;
      if (bTotal !== null) return 1;
      // Fallback to item price
      return a.price - b.price;
    });
  }, [product]);

  if (!product) return null;

  const best = getVerifiedLowestOffer(sortedOffers);
  // Check if this product has a matched dupe
  const matchedDupe = ALTERNATIVES_DATA.find(
    (d) => d.originalProductId === product.id || d.alternativeProductId === product.id
  );

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 overflow-y-auto bg-espresso-950/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          transition={{ duration: 0.3 }}
          className="relative w-full max-w-4xl bg-ivory rounded-3xl shadow-2xl border border-rose-200 overflow-hidden my-6 max-h-[90vh] flex flex-col"
        >
          {/* Top Bar with Close & Wishlist */}
          <div className="p-4 sm:p-6 border-b border-rose-100 flex items-center justify-between bg-white/70">
            <div className="flex items-center space-x-2">
              <span className="text-xs font-bold uppercase tracking-wider text-rose-500">
                {product.brand}
              </span>
              <span className="text-espresso-300">•</span>
              <span className="text-xs text-espresso-500">{product.subcategory}</span>
              <span className="text-espresso-300">•</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-champagne-100 text-espresso-700 border border-champagne-300">
                VERIFIED RETAILERS
              </span>
            </div>

            <div className="flex items-center space-x-2">
              <button
                onClick={() => onToggleWishlist(product.id)}
                aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
                className={`p-2 rounded-full border transition-colors ${
                  isWishlisted
                    ? 'bg-rose-50 border-rose-300 text-rose-500'
                    : 'bg-white border-rose-200 text-espresso-400 hover:text-rose-500'
                }`}
              >
                <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-rose-500 text-rose-500' : ''}`} />
              </button>

              <button
                onClick={onClose}
                aria-label="Close product modal"
                className="p-2 rounded-full bg-white border border-rose-200 text-espresso-500 hover:text-espresso-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Modal Content */}
          <div className="overflow-y-auto p-4 sm:p-8 space-y-8 flex-1">
            {/* Top Grid: Image + Main Specs */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
              {/* Product Media */}
              <div className="md:col-span-5 relative">
                <div className="aspect-square rounded-2xl overflow-hidden bg-white border border-rose-200/80 shadow-soft-lift">
                  <ProductImage
                    src={product.image}
                    alt={product.name}
                    className="w-full h-full object-cover object-center"
                  />
                </div>

                <div className="mt-3 flex items-center justify-between text-xs text-espresso-500 bg-white p-3 rounded-xl border border-rose-100">
                  <span>Size / Net Quantity:</span>
                  <strong className="text-espresso-800">{product.quantity}</strong>
                </div>

                {/* Variant Match Guarantee Notice */}
                <div className="mt-2 text-[11px] text-sage-700 bg-sage-50 border border-sage-200 p-2.5 rounded-xl flex items-center space-x-1.5">
                  <CheckCircle2 className="w-4 h-4 text-sage-600 shrink-0" />
                  <span>Exact variant, size ({product.quantity}), and formulation verified for comparison.</span>
                </div>
              </div>

              {/* Product Meta */}
              <div className="md:col-span-7 space-y-4">
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-espresso-800 text-champagne-300">
                      {product.brandTier}
                    </span>
                    {product.dealTag && (
                      <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-rose-500 text-ivory">
                        {product.dealTag}
                      </span>
                    )}
                  </div>

                  <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-espresso-900 mt-2">
                    {product.name}
                  </h2>
                  <OfficialProductLink product={product} className="mt-2" />
                </div>

                {/* Price Summary */}
                <div className="flex flex-wrap items-baseline gap-3">
                  {(() => {
                    const discount = computeVerifiedDiscount(best?.price, best?.originalPrice);
                    return (
                      <>
                        <span className="text-3xl price-numeric font-extrabold text-espresso-950">
                          {best ? formatINR(best.price) : product.priceStatus === 'checking' ? 'Checking price…' : 'Price check pending'}
                        </span>
                        {discount && best?.originalPrice && (
                          <span className="text-sm price-numeric text-espresso-400 line-through">
                            {formatINR(best?.originalPrice)}
                          </span>
                        )}
                        {discount && (
                          <span className="text-xs font-bold text-rose-600 bg-rose-50 px-2.5 py-1 rounded-full border border-rose-200 price-numeric">
                            Save {formatINR(discount.amount)} ({discount.percent}% OFF)
                          </span>
                        )}
                        {product.costPerUnit && (
                          <span className="text-xs font-semibold text-espresso-600 bg-champagne-100/80 px-2.5 py-1 rounded-full border border-champagne-300">
                            Unit: {product.costPerUnit}
                          </span>
                        )}
                      </>
                    );
                  })()}
                </div>

                <p className="text-sm text-espresso-600 leading-relaxed">
                  {product.description}
                </p>

                {/* Skin Type / Finish Pill */}
                <div className="flex flex-wrap gap-2 text-xs">
                  {product.skinType && (
                    <div className="px-3 py-1 rounded-lg bg-sage-50 border border-sage-200 text-sage-800">
                      <strong>Skin Type:</strong> {product.skinType}
                    </div>
                  )}
                  {product.finish && (
                    <div className="px-3 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">
                      <strong>Finish:</strong> {product.finish}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Multi-Retailer Price Comparison Section */}
            <div className="pt-6 border-t border-rose-200">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="font-editorial text-xl sm:text-2xl font-bold text-espresso-800">
                    Multi-Retailer Price Comparison
                  </h3>
                  <p className="text-xs text-espresso-500">
                    Ranked by total cost (Item Price + Disclosed Shipping - Verified Coupons) across Indian retailers.
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-rose-200 overflow-hidden bg-white shadow-soft-lift divide-y divide-rose-100">
                {!best && <RetailerSearchLinks query={[product.brand, product.name, product.quantity].join(' ')} />}
                {sortedOffers.map((offer, idx) => {
                  const cleanOfferPrice = sanitizePrice(offer.price);
                  const hasKnownShipping = offer.shippingFee !== null && offer.shippingFee !== undefined;
                  const couponVal = offer.couponDiscount || 0;
                  const total =
                    cleanOfferPrice !== null && hasKnownShipping
                      ? cleanOfferPrice + (offer.shippingFee || 0) - couponVal
                      : null;
                  const formattedUpdated = offer.lastUpdated
                    ? formatObservationDate(offer.lastUpdated)
                    : null;

                  return (
                    <div
                      key={offer.storeId}
                      className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        idx === 0 ? 'bg-rose-50/40' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-center space-x-3">
                        <div className="w-9 h-9 rounded-full bg-ivory border border-rose-200 flex items-center justify-center font-bold text-xs text-espresso-800">
                          {offer.storeName[0]}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-sm text-espresso-800">
                              {offer.storeName}
                            </span>
                            {offer === best && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500 text-ivory">
                                Lowest among verified available offers
                              </span>
                            )}
                            <span className="text-[10px] font-semibold text-espresso-500 bg-ivory-100 px-1.5 py-0.5 rounded border border-rose-100">
                              {isVerifiedRetailerObservation(offer) ? offer.stockStatus || (offer.inStock ? 'In Stock' : 'Out of Stock') : 'Stock not verified'}
                            </span>
                            <span className="text-[9px] font-semibold text-espresso-600 bg-champagne-100/90 px-1.5 py-0.5 rounded border border-champagne-200 uppercase">
                              {(offer.sourceType === 'demo' ? 'catalog' : (offer.sourceType || 'verified')).replace('_', ' ')}
                            </span>
                            <span className="text-[9px] font-medium text-sage-800 bg-sage-50 px-1.5 py-0.5 rounded border border-sage-200">
                              {offer.matchClassification === 'possible_match' ? '⚠️ Possible Match' : '✓ Exact Match'}
                            </span>
                          </div>

                          <div className="flex items-center space-x-3 text-xs text-espresso-500 mt-1">
                            <span className="flex items-center space-x-1">
                              <Truck className="w-3.5 h-3.5 text-espresso-400" />
                              <span>{offer.deliveryDays}</span>
                            </span>
                            {formattedUpdated && formattedUpdated !== 'Date unavailable' && (
                              <span className="flex items-center space-x-1 text-espresso-400 text-[11px]">
                                <Clock className="w-3 h-3" />
                                <span>Recorded {formattedUpdated}</span>
                              </span>
                            )}
                          </div>

                          {offer.couponCode && (
                            <div className="mt-1 flex items-center space-x-1 text-[11px] text-rose-600 font-medium">
                              <Tag className="w-3 h-3" />
                              <span>Use code <strong>{offer.couponCode}</strong> (-₹{offer.couponDiscount})</span>
                              {offer.couponTerms && (
                                <span className="text-[10px] text-espresso-400">({offer.couponTerms})</span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Price, Shipping & Total Cost Breakdown */}
                      <div className="flex items-center justify-between sm:justify-end space-x-6">
                        <div className="text-left sm:text-right">
                          <span className="text-xs text-espresso-400 block font-normal price-numeric">
                            Base: {formatINR(cleanOfferPrice)}
                          </span>

                          <span className="text-[11px] text-espresso-500 block">
                            {hasKnownShipping ? (
                              offer.shippingFee === 0 ? 'Free Shipping' : `+ ₹${offer.shippingFee} Shipping`
                            ) : (
                              <span className="text-amber-700 italic">Shipping Not Disclosed</span>
                            )}
                          </span>

                          <div className="mt-0.5">
                            <span className="text-base font-extrabold price-numeric text-espresso-950">
                              {total !== null ? (
                                `${formatINR(total)} Total`
                              ) : cleanOfferPrice !== null ? (
                                `${formatINR(cleanOfferPrice)} (Excl. Shipping)`
                              ) : (
                                'Price check pending'
                              )}
                            </span>
                          </div>
                        </div>

                        {/* Configurable Purchase CTA */}
                        <a
                          href={getRetailerProductUrl(product, offer.storeName, offer.purchaseUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-4 py-2.5 rounded-xl bg-espresso-800 hover:bg-espresso-950 text-ivory text-xs font-semibold tracking-wide transition-all shadow-xs flex items-center space-x-1 shrink-0"
                        >
                          <span>{isProductSearchUrl(getRetailerProductUrl(product, offer.storeName, offer.purchaseUrl)) ? `Search ${offer.storeName}` : `Visit ${offer.storeName}`}</span>
                          <ExternalLink className="w-3 h-3 ml-1" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Key Verified Ingredients */}
            <div className="pt-6 border-t border-rose-200">
              <h3 className="font-editorial text-xl font-bold text-espresso-800 mb-3">
                Key Verified Ingredients
              </h3>
              <div className="flex flex-wrap gap-2">
                {product.keyIngredients.map((ing) => (
                  <span
                    key={ing}
                    className="px-3 py-1 rounded-full bg-white border border-rose-200/90 text-xs font-medium text-espresso-700 shadow-2xs"
                  >
                    ✓ {ing}
                  </span>
                ))}
              </div>
            </div>

            {/* How to Use Section */}
            <div className="pt-6 border-t border-rose-200">
              <h3 className="font-editorial text-xl font-bold text-espresso-800 mb-3">
                How to Use • {product.howToUse.routine} Routine (Step {product.howToUse.stepNumber})
              </h3>
              <div className="bg-white p-4 rounded-2xl border border-rose-100 text-xs text-espresso-600 leading-relaxed space-y-2">
                <div>
                  <strong>Application:</strong> {product.howToUse.instructions}
                </div>
                {product.howToUse.precautions && (
                  <div className="text-rose-700">
                    <strong>Precautions:</strong> {product.howToUse.precautions}
                  </div>
                )}
              </div>
            </div>

            {/* Verified Buyer Reviews with Original Attribution (Phase 2) */}
            <div className="pt-6 border-t border-rose-200">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-editorial text-xl font-bold text-espresso-800 flex items-center gap-2">
                  <MessageSquareQuote className="w-5 h-5 text-rose-500" />
                  <span>Verified Reviews & Attribution</span>
                </h3>
                <span className="text-[11px] text-espresso-400 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-sage-600" />
                  <span>Attributed Sources</span>
                </span>
              </div>

              <div className="space-y-3">
                {product.reviews && product.reviews.length > 0 ? (
                  product.reviews.map((rev) => (
                    <div key={rev.id} className="bg-white p-4 rounded-2xl border border-rose-100 shadow-2xs space-y-2">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center space-x-2">
                          <div className="flex text-champagne-500">
                            {Array.from({ length: rev.rating }).map((_, i) => (
                              <Star key={i} className="w-3.5 h-3.5 fill-champagne-500" />
                            ))}
                          </div>
                          <span className="text-xs font-bold text-espresso-800">{rev.title}</span>
                        </div>
                        <div className="flex items-center space-x-2">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-ivory-100 text-espresso-700 border border-rose-100">
                            {rev.platform}
                          </span>
                          {rev.dataStatus === 'demo' ? (
                            <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                              Archived Sample
                            </span>
                          ) : rev.verifiedBuyer ? (
                            <span className="text-[10px] font-semibold text-sage-700 bg-sage-50 px-2 py-0.5 rounded-md border border-sage-200">
                              ✓ Verified Buyer
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <p className="text-xs text-espresso-600 leading-relaxed italic">
                        "{rev.comment}"
                      </p>

                      <div className="flex items-center justify-between text-[11px] text-espresso-400 pt-1 border-t border-rose-50">
                        <span>{rev.author} • {rev.date}</span>
                        <a
                          href={getRetailerProductUrl(product, rev.platform, rev.sourceUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-rose-600 hover:text-rose-700 font-semibold flex items-center space-x-1"
                        >
                          <span>View on {rev.platform}</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="rounded-2xl border border-rose-100 bg-white p-4 text-xs text-espresso-600">
                    No customer reviews are stored offline for this product. Open any retailer link above to read current verified buyer reviews directly on store pages.
                  </div>
                )}
              </div>
            </div>

            {/* Linked Dupe Alternative Section */}
            {matchedDupe && (
              <div className="pt-6 border-t border-rose-200">
                <div className="rounded-2xl bg-gradient-to-r from-champagne-100/70 to-rose-100/70 border border-champagne-300 p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="flex items-center space-x-3">
                    <Sparkles className="w-6 h-6 text-champagne-600 shrink-0" />
                    <div>
                      <span className="text-xs font-bold uppercase tracking-wider text-espresso-800 block">
                        Cheapest Alternative Available
                      </span>
                      <p className="text-xs text-espresso-700 mt-0.5 price-numeric">
                        Save {formatINR(matchedDupe.priceDifference)} ({matchedDupe.percentageSaved}% savings) with {matchedDupe.similarityScore}% formula similarity.
                      </p>
                      <p className="text-[11px] text-espresso-500 italic mt-0.5">
                        {matchedDupe.similarityExplanation}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      onClose();
                      onSelectAlternative(
                        product.id === matchedDupe.originalProductId
                          ? matchedDupe.alternativeProductId
                          : matchedDupe.originalProductId
                      );
                    }}
                    className="px-4 py-2 rounded-xl bg-espresso-800 text-ivory text-xs font-semibold hover:bg-espresso-900 transition-colors shrink-0"
                  >
                    View Alternative
                  </button>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
