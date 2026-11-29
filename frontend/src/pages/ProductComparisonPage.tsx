import { motion } from 'motion/react';
import {
  ArrowLeft,
  Bell,
  CheckCircle2,
  ExternalLink,
  Heart,
  RefreshCw,
  Star,
  TrendingDown,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useCatalogue } from '@/context/contextObjects';
import { useWishlistState } from '@/context/contextObjects';
import {
  formatINR,
  getAutoLiveComparison,
  getLowestOffer,
  getProductBySlug,
  getSortedOffers,
  getVerifiedDiscountPercent,
} from '@/services/catalogService';
import type { Product } from '@/types';
import { findProductBySlugOrId } from '@/utils/slug';

export function ProductComparisonPage() {
  const { slug } = useParams<{ slug: string }>();
  const { products } = useCatalogue();
  const { isWishlisted, toggleWishlist } = useWishlistState();

  const localProduct = slug ? findProductBySlugOrId(products, slug) : undefined;
  const [fetchedProduct, setFetchedProduct] = useState<Product | undefined>(undefined);
  const [checkingLive, setCheckingLive] = useState(false);
  const [liveMessage, setLiveMessage] = useState<string | null>(null);
  const [customTargetPrice, setCustomTargetPrice] = useState<string | null>(null);
  const [isTracking, setIsTracking] = useState<boolean>(false);

  useEffect(() => {
    if (!slug || localProduct) return;
    let active = true;
    getProductBySlug(slug).then((fetched) => {
      if (active && fetched) setFetchedProduct(fetched);
    });
    return () => {
      active = false;
    };
  }, [slug, localProduct]);

  const product = localProduct ?? fetchedProduct;
  const targetPriceInput =
    customTargetPrice ?? (product ? String(Math.round(product.price * 0.9)) : '');

  if (!product) {
    return (
      <div className="bg-[#F5F0EB] py-24 text-center">
        <h1 className="font-editorial text-4xl text-[#242124]">Product not found</h1>
        <Link
          to="/discover"
          className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#49353D] px-6 py-3 text-xs font-semibold text-[#FFFCFA]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Discover
        </Link>
      </div>
    );
  }

  const offers = getSortedOffers(product);
  const lowestOffer = getLowestOffer(product);
  const discount = getVerifiedDiscountPercent(product);
  const saved = isWishlisted(product.id);
  const history = product.priceHistory ?? [];

  const handleLiveRefresh = async () => {
    setCheckingLive(true);
    setLiveMessage(null);
    try {
      const res = await getAutoLiveComparison(undefined, product.slug || slug, true);
      if (res && res.offers.length > 0) {
        setLiveMessage(
          `Checked ${res.summary.retailersChecked} retailers (${res.summary.retailersRetrieved} live offers retrieved).`
        );
      } else {
        setLiveMessage('Live backend bridge unavailable; displaying verified catalog offers.');
      }
    } catch {
      setLiveMessage('Live backend bridge unavailable; displaying verified catalog offers.');
    } finally {
      setCheckingLive(false);
    }
  };

  return (
    <div className="bg-[#F5F0EB] py-10 sm:py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Link
          to="/discover"
          className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-[#49353D] uppercase hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Catalog
        </Link>

        {/* Product Overview */}
        <div className="mt-6 grid grid-cols-1 gap-10 lg:grid-cols-12">
          <div className="flex items-center justify-center rounded-[28px] border border-[#49353D]/12 bg-[#FFFCFA] p-10 lg:col-span-5">
            <img
              src={product.image}
              alt={`${product.brand} ${product.name}`}
              className="max-h-96 w-full object-contain"
            />
          </div>

          <div className="flex flex-col justify-center lg:col-span-7">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-semibold tracking-[0.18em] text-[#49353D] uppercase">
                {product.brand} · {product.subcategory} · {product.quantity}
              </span>
              {typeof product.rating === 'number' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FFFCFA] px-3 py-1 text-xs font-medium tabular-nums">
                  <Star className="h-3.5 w-3.5 fill-[#49353D] text-[#49353D]" />
                  {product.rating.toFixed(1)}
                  {typeof product.reviewCount === 'number' && ` (${product.reviewCount})`}
                </span>
              )}
            </div>

            <h1 className="font-editorial mt-3 text-4xl font-medium text-[#242124] sm:text-5xl">
              {product.name}
            </h1>

            <p className="mt-4 text-sm leading-relaxed text-[#242124]/75">
              {product.description}
            </p>

            {/* Lowest Price Callout */}
            <div className="mt-6 flex flex-wrap items-baseline gap-4 rounded-2xl border border-[#49353D]/15 bg-[#FFFCFA] p-5">
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-[#49353D] uppercase">
                  Lowest Verified Price
                </p>
                <div className="mt-1 flex items-baseline gap-3">
                  <span className="text-3xl font-semibold text-[#242124] tabular-nums">
                    {formatINR(lowestOffer?.price ?? product.price)}
                  </span>
                  {product.originalPrice && product.originalPrice > (lowestOffer?.price ?? product.price) && (
                    <span className="text-sm text-[#242124]/45 line-through tabular-nums">
                      {formatINR(product.originalPrice)}
                    </span>
                  )}
                  {discount !== null && (
                    <span className="rounded-full bg-[#49353D] px-2.5 py-0.5 text-xs font-semibold text-[#FFFCFA] tabular-nums">
                      {discount}% OFF
                    </span>
                  )}
                </div>
              </div>

              <div className="ml-auto flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => toggleWishlist(product.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2.5 text-xs font-semibold transition ${
                    saved
                      ? 'border-[#49353D] bg-[#49353D] text-[#FFFCFA]'
                      : 'border-[#49353D]/25 bg-[#F5F0EB] text-[#242124] hover:border-[#49353D]'
                  }`}
                >
                  <Heart className={`h-4 w-4 ${saved ? 'fill-current' : ''}`} />
                  {saved ? 'Saved in Wishlist' : 'Save to Wishlist'}
                </button>

                {lowestOffer && (
                  <a
                    href={lowestOffer.purchaseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#49353D] px-5 py-2.5 text-xs font-semibold text-[#FFFCFA] transition hover:opacity-95"
                  >
                    Buy at {lowestOffer.storeName}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            </div>

            {/* Key Ingredients */}
            <div className="mt-5 flex flex-wrap gap-2">
              {product.keyIngredients.map((ing) => (
                <span
                  key={ing}
                  className="rounded-full border border-[#49353D]/15 bg-[#FFFCFA] px-3 py-1 text-xs font-medium text-[#242124]"
                >
                  {ing}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Merchant Comparison Table */}
        <section className="mt-12 rounded-[28px] border border-[#49353D]/12 bg-[#FFFCFA] p-6 sm:p-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <p className="text-xs font-semibold tracking-[0.18em] text-[#49353D] uppercase">
                Merchant Offers
              </p>
              <h2 className="font-editorial mt-1 text-3xl font-medium text-[#242124]">
                Side-by-Side Retailer Comparison
              </h2>
            </div>

            <button
              type="button"
              onClick={handleLiveRefresh}
              disabled={checkingLive}
              className="inline-flex items-center gap-2 rounded-full border border-[#49353D]/25 bg-[#F5F0EB] px-4 py-2 text-xs font-semibold text-[#242124] transition hover:bg-[#E5D7D3] disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingLive ? 'animate-spin' : ''}`} />
              {checkingLive ? 'Checking Live Prices...' : 'Check Live Merchant Prices'}
            </button>
          </div>

          {liveMessage && (
            <p className="mt-3 rounded-xl bg-[#E5D7D3]/50 px-4 py-2 text-xs text-[#49353D]">
              {liveMessage}
            </p>
          )}

          <div className="mt-6 space-y-3">
            {offers.map((offer, idx) => (
              <motion.div
                key={offer.storeId}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.05 }}
                className={`flex flex-col justify-between gap-4 rounded-2xl border p-4 sm:flex-row sm:items-center ${
                  idx === 0 && offer.inStock
                    ? 'border-[#49353D]/35 bg-[#E5D7D3]/25'
                    : 'border-[#49353D]/12 bg-[#F5F0EB]/55'
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-base font-semibold text-[#242124]">
                      {offer.storeName}
                    </span>
                    {idx === 0 && offer.inStock && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#49353D] px-2.5 py-0.5 text-[10px] font-semibold text-[#FFFCFA]">
                        <CheckCircle2 className="h-3 w-3" />
                        Lowest Price
                      </span>
                    )}
                    {!offer.inStock && (
                      <span className="rounded-full bg-[#242124]/10 px-2.5 py-0.5 text-[10px] font-medium text-[#242124]/70">
                        Out of Stock
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[#242124]/65">
                    Delivery: {offer.deliveryDays} ·{' '}
                    {offer.shippingFee === 0
                      ? 'Free shipping'
                      : offer.shippingFee !== null
                        ? `Shipping ${formatINR(offer.shippingFee)}`
                        : 'Shipping calculated at checkout'}
                    {offer.couponCode && ` · Code ${offer.couponCode}`}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-5 sm:justify-end">
                  <div className="text-right">
                    <p className="text-xl font-semibold text-[#242124] tabular-nums">
                      {formatINR(offer.price)}
                    </p>
                    {offer.originalPrice && offer.originalPrice > offer.price && (
                      <p className="text-xs text-[#242124]/45 line-through tabular-nums">
                        {formatINR(offer.originalPrice)}
                      </p>
                    )}
                  </div>

                  <a
                    href={offer.purchaseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#49353D] px-5 py-2.5 text-xs font-semibold text-[#FFFCFA] transition hover:opacity-90"
                  >
                    Visit Store
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </motion.div>
            ))}
          </div>
        </section>

        {/* Price History & Target Price Alert */}
        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-2">
          <section className="rounded-[28px] border border-[#49353D]/12 bg-[#FFFCFA] p-6 sm:p-8">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-[0.16em] text-[#49353D] uppercase">
              <TrendingDown className="h-4 w-4" />
              Price History
            </div>
            <h3 className="font-editorial mt-2 text-2xl font-medium text-[#242124]">
              Recorded Price Points
            </h3>
            {history.length === 0 ? (
              <p className="mt-3 text-sm text-[#242124]/65">
                Historical price tracking is being collected for this SKU.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {history.map((point) => (
                  <div
                    key={`${point.date}-${point.store}`}
                    className="flex items-center justify-between rounded-xl bg-[#F5F0EB]/70 px-4 py-2.5 text-xs"
                  >
                    <span className="text-[#242124]/75">
                      {point.date} · {point.store}
                    </span>
                    <span className="font-semibold text-[#242124] tabular-nums">
                      {formatINR(point.price)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-[28px] border border-[#49353D]/12 bg-[#FFFCFA] p-6 sm:p-8">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-[0.16em] text-[#49353D] uppercase">
              <Bell className="h-4 w-4" />
              Price Drop Alert
            </div>
            <h3 className="font-editorial mt-2 text-2xl font-medium text-[#242124]">
              Track Target Price
            </h3>
            <p className="mt-2 text-sm text-[#242124]/70">
              Set your ideal INR target price to highlight when a merchant drops below your goal.
            </p>

            <div className="mt-5 flex flex-wrap gap-3">
              <input
                type="number"
                min={1}
                value={targetPriceInput}
                onChange={(e) => setCustomTargetPrice(e.target.value)}
                aria-label="Target price in INR"
                className="w-36 rounded-full border border-[#49353D]/20 bg-[#F5F0EB] px-4 py-2.5 text-sm font-medium text-[#242124] tabular-nums focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setIsTracking((prev) => !prev)}
                className="rounded-full bg-[#49353D] px-6 py-2.5 text-xs font-semibold text-[#FFFCFA] transition hover:opacity-95"
              >
                {isTracking ? 'Tracking Active (Stop)' : 'Start Price Tracking'}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
