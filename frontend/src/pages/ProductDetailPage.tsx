import React, { lazy, Suspense, useState, useMemo, useEffect } from 'react';
import { searchUniversalProducts, convertWorkerSearchProduct } from '../lib/searchEngine';
import { useParams, useNavigate, Link, useLocation } from 'react-router-dom';
import {
  Heart,
  Bell,
  ArrowLeft,
  Share2,
  CheckCircle2,
  Sparkles,
  Star,
  AlertTriangle,
  Bot,
} from 'lucide-react';

import { useCatalogue } from '../hooks/useCatalogue';
import { ProductImage } from '../components/ProductImage';
import { OfficialProductLink } from '../components/OfficialProductLink';
import { ALTERNATIVES_DATA } from '../data/alternatives';
import { findProductBySlugOrId, generateProductSlug } from '../utils/slug';
import { PriceTrackingModal } from '../components/PriceTrackingModal';
import { BeautyUsageGuide } from '../components/BeautyUsageGuide';
import { ReviewIntelligenceHub } from '../components/ReviewIntelligenceHub';
import { LiveRetailerPriceComparison } from '../components/LiveRetailerPriceComparison';
import { PriceHistoryPanel } from '../components/PriceHistoryPanel';
import { useWishlist } from '../hooks/useWishlist';
import { usePriceTracker } from '../hooks/usePriceTracker';
import { computePricePerUnit, computeVerifiedDiscount, formatINR, getVerifiedLowestOffer, preferRetailerObservation } from '../lib/validation';
import type { Product, RetailerOffer } from '../types';

const BeautyAssistantDrawer = lazy(() =>
  import('../components/BeautyAssistantDrawer').then((m) => ({
    default: m.BeautyAssistantDrawer,
  }))
);

export const ProductDetailPage: React.FC = () => {
  const { products: PRODUCTS_DATA } = useCatalogue();
  const { slugOrId } = useParams<{ slugOrId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const routeState = location.state as { product?: Product; fromDiscovery?: boolean; searchQuery?: string } | null;
  const routeProduct = routeState?.product;
  const [discoveredProduct, setDiscoveredProduct] = useState<Product>();
  const [resolving, setResolving] = useState(false);
  const recoveryQuery = new URLSearchParams(location.search).get('q') || '';
  const fromDiscovery = Boolean(routeState?.fromDiscovery);
  const stateSearchQuery = routeState?.searchQuery;
  const lastSearchQuery = useMemo(() => {
    if (stateSearchQuery) return stateSearchQuery;
    try {
      return sessionStorage.getItem('pricewise:last-search-query') || '';
    } catch {
      return '';
    }
  }, [stateSearchQuery]);

  // Wishlist and Price Tracking Hooks
  const { isWishlisted, toggleWishlist } = useWishlist();
  const { isTracking, getTrackedRecord, startTracking, stopTracking } = usePriceTracker();

  // Modal State
  const [isTrackerModalOpen, setIsTrackerModalOpen] = useState(false);
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [resolvedOffers, setResolvedOffers] = useState<{id: string; offers: RetailerOffer[]} | null>(null);

  // Lookup product
  const baseProduct = useMemo(() => {
    const catalogueProduct = findProductBySlugOrId(PRODUCTS_DATA, slugOrId || '');
    if (catalogueProduct) return catalogueProduct;
    if (routeProduct && (routeProduct.slug === slugOrId || routeProduct.id === slugOrId)) return routeProduct;
    if (discoveredProduct && (discoveredProduct.slug === slugOrId || discoveredProduct.id === slugOrId)) return discoveredProduct;
    try {
      const saved = localStorage.getItem(`pricewise:search-product:${slugOrId}`) || sessionStorage.getItem(`pricewise:search-product:${slugOrId}`);
      if (saved) return JSON.parse(saved) as Product;
    } catch { /* The not-found state remains usable when storage is unavailable. */ }
    return undefined;
  }, [slugOrId, PRODUCTS_DATA, routeProduct, discoveredProduct]);

  useEffect(() => {
    if (baseProduct || !recoveryQuery) return;
    let active = true;
    setResolving(true);
    void searchUniversalProducts(recoveryQuery).then(rows => {
      if (active) setDiscoveredProduct(rows.map(convertWorkerSearchProduct).find(p => p.id === slugOrId || p.slug === slugOrId));
    }).catch(() => {}).finally(() => { if (active) setResolving(false); });
    return () => { active = false; };
  }, [baseProduct, recoveryQuery, slugOrId]);

  useEffect(() => {
    if (!baseProduct) return;
    try {
      const previous = JSON.parse(localStorage.getItem('pricewise:recently-viewed') || '[]') as Product[];
      localStorage.setItem('pricewise:recently-viewed', JSON.stringify([baseProduct, ...(Array.isArray(previous) ? previous : []).filter(p => p.id !== baseProduct.id)].slice(0,8)));
      localStorage.setItem(`pricewise:search-product:${baseProduct.slug || baseProduct.id}`, JSON.stringify(baseProduct));
    } catch { /* Storage is optional. */ }
  }, [baseProduct]);

  const product = useMemo(() => {
    if (!baseProduct || resolvedOffers?.id !== baseProduct.id) return baseProduct;
    const byStore = new Map<string, RetailerOffer>();
    for (const offer of [...baseProduct.storeOffers, ...resolvedOffers.offers]) {
      byStore.set(offer.storeId, preferRetailerObservation(byStore.get(offer.storeId), offer));
    }
    return {...baseProduct, storeOffers: [...byStore.values()]};
  }, [baseProduct, resolvedOffers]);

  // Polished 404 Not Found State
  if (!product && resolving) return <main className="pw-results" role="status"><h1>Finding your beauty…</h1><div className="pw-skeleton" /></main>;
  if (!product) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center p-6 text-center max-w-xl mx-auto space-y-4">
        <div className="w-16 h-16 rounded-full bg-rose-100 flex items-center justify-center text-rose-500 mb-2">
          <AlertTriangle className="w-8 h-8" />
        </div>
        <span className="text-xs font-bold uppercase tracking-widest text-rose-600">
          404 • Product Not Found
        </span>
        <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-espresso-900">
          We Couldn't Find That Product
        </h1>
        <p className="text-sm text-espresso-600 leading-relaxed">
          The requested product route <code>"{slugOrId}"</code> may have been moved, renamed, or is currently unavailable in our curated Indian beauty catalog.
        </p>
        <div className="pt-4 flex flex-col sm:flex-row items-center gap-3">
          <button
            onClick={() => navigate('/')}
            className="px-6 py-3 rounded-xl bg-espresso-800 hover:bg-espresso-950 text-ivory text-xs font-bold tracking-wide transition-all shadow-xs flex items-center space-x-2"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Return to Product Discovery</span>
          </button>
        </div>
      </div>
    );
  }

  // Linked alternative dupe
  const matchedDupe = ALTERNATIVES_DATA.find(
    (d) => d.originalProductId === product.id || d.alternativeProductId === product.id
  );

  const isBeautyProduct = ['skincare', 'makeup', 'haircare', 'bodycare'].includes(product.category);
  const verifiedOffer = getVerifiedLowestOffer(product.storeOffers);
  const hasVerifiedLivePrice = Boolean(verifiedOffer);
  const hasLiveInStockPrice = hasVerifiedLivePrice;
  const displayPrice = verifiedOffer?.price ?? 0;
  const displayMrp = verifiedOffer?.originalPrice;
  const isTracked = isTracking(product.id);
  const trackingRecord = getTrackedRecord(product.id);
  const wishlisted = isWishlisted(product.id);

  const handleShare = () => {
    const canonicalSlug = product.slug || generateProductSlug(product);
    const fullUrl = `${window.location.origin}${import.meta.env.BASE_URL}product/${canonicalSlug}?q=${encodeURIComponent(product.brand + ' ' + product.name)}`;
    navigator.clipboard.writeText(fullUrl).then(() => {
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2500);
    });
  };

  return (
    <div className="pw-product-page bg-cream text-forest-950 pb-20">
      {/* Sticky Breadcrumbs & Navigation Bar — high z-50 & opaque cream/95 so badges never overlap on mobile */}
      <div className="sticky top-0 z-50 border-b border-watermelon-100 bg-cream/95 backdrop-blur-md shadow-xs">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-2">
          {/* Breadcrumbs */}
          <nav className="flex min-w-0 items-center space-x-1.5 sm:space-x-2 text-xs text-forest-600 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <Link to="/" className="hover:text-watermelon-600 transition-colors shrink-0">
              Discovery
            </Link>
            <span className="shrink-0">/</span>
            <span className="capitalize shrink-0">{product.category}</span>
            <span className="shrink-0">/</span>
            <span className="shrink-0">{product.subcategory}</span>
            <span className="shrink-0">/</span>
            <span className="font-semibold text-forest-950 truncate max-w-[140px] sm:max-w-[220px]">
              {product.name}
            </span>
          </nav>

          {/* Quick Back Action */}
          <button
            type="button"
            onClick={() => {
              if (fromDiscovery && lastSearchQuery) {
                navigate(`/?search=${encodeURIComponent(lastSearchQuery)}`);
              } else if (fromDiscovery) {
                navigate(-1);
              } else {
                navigate('/');
              }
            }}
            className="px-3 py-1.5 rounded-lg bg-white border border-watermelon-200/80 hover:bg-watermelon-50 text-forest-800 text-xs font-semibold flex items-center space-x-1.5 transition-colors shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-watermelon-500" />
            <span className="sm:hidden">Back</span>
            <span className="hidden sm:inline">Back to all products</span>
          </button>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 space-y-10">
        {/* Main Product Hero Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Image & Size */}
          <div className="lg:col-span-5 space-y-4">
            <div className="aspect-square w-full rounded-3xl overflow-hidden bg-white border border-rose-200/90 shadow-luxury-card relative">
              <ProductImage
                src={product.image}
                alt={product.name}
                className="w-full h-full object-cover object-center"
              />

              {/* Floating Badges */}
              <div className="absolute top-4 left-4 flex flex-col gap-1.5">
                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-espresso-900 text-champagne-300 shadow-xs">
                  {product.brandTier}
                </span>
                {product.dealTag && (
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-rose-500 text-ivory shadow-xs">
                    {product.dealTag}
                  </span>
                )}
              </div>

              {/* Retailer Availability Label */}
              <div className="absolute bottom-4 left-4">
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white/90 backdrop-blur-xs text-espresso-700 border border-rose-100">
                  INDIAN RETAILER LISTINGS
                </span>
              </div>
            </div>

            {/* Size & Variant Notice */}
            <div className="bg-white p-3.5 rounded-2xl border border-rose-100 flex items-center justify-between text-xs text-espresso-600">
              <span>{isBeautyProduct ? 'Standard Package Size:' : 'Package / configuration:'}</span>
              <strong className="text-espresso-900 font-sans">{product.quantity}</strong>
            </div>

            <div className="text-[11px] text-sage-800 bg-sage-50 border border-sage-200/80 p-3 rounded-2xl flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 text-sage-600 shrink-0" />
              <span>Confirm the exact size, model, configuration, seller and region on the retailer page before purchase.</span>
            </div>
          </div>

          {/* Right Column: Meta, Pricing, & Action CTAs */}
          <div className="lg:col-span-7 space-y-6">
            <div>
              <div className="flex items-center space-x-2 text-xs font-bold uppercase tracking-wider text-rose-500 mb-1">
                <span>{product.brand}</span>
                <span>•</span>
                <span>{product.subcategory}</span>
              </div>

              <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-espresso-950 leading-tight">
                {product.name}
              </h1>

              {/* Rating */}
              {product.rating && (
                <div className="flex items-center space-x-2 mt-2">
                  <div className="flex text-champagne-500">
                    <Star className="w-4 h-4 fill-champagne-500" />
                    <span className="text-xs font-bold text-espresso-800 ml-1.5">{product.rating}</span>
                  </div>
                  <span className="text-xs text-espresso-400">
                    ({product.reviewCount?.toLocaleString('en-IN')} catalogue reviews)
                  </span>
                </div>
              )}
            </div>

            {/* Price Box */}
            <div className="bg-white p-5 rounded-3xl border border-rose-200/80 shadow-soft-lift space-y-3">
              {isTracked && trackingRecord?.targetPrice && hasLiveInStockPrice && displayPrice > 0 && displayPrice <= trackingRecord.targetPrice && (
                <div className="p-3 rounded-2xl bg-gradient-to-r from-emerald-50 via-teal-50 to-white border border-emerald-300 flex items-center justify-between text-xs text-emerald-950 shadow-xs">
                  <div className="flex items-center space-x-2">
                    <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
                    <span className="price-numeric">
                      <strong>Price Drop Hit! Target Reached:</strong> Current verified price {formatINR(displayPrice)} meets your alert threshold of {formatINR(trackingRecord.targetPrice)}.
                    </span>
                  </div>
                </div>
              )}

              <span className="text-xs font-bold uppercase tracking-wider text-olive-600 block">
                {displayPrice > 0 ? `Verified live price${computePricePerUnit(displayPrice, product.quantity)?.formatted ? ` · ${computePricePerUnit(displayPrice, product.quantity)?.formatted}` : ''}` : 'Price not verified yet'}
              </span>

              {displayPrice > 0 ? (() => {
                const discount = hasVerifiedLivePrice ? computeVerifiedDiscount(displayPrice, displayMrp) : null;
                return (
                  <div className="flex items-baseline space-x-3">
                    <span className="text-3xl sm:text-4xl price-numeric font-extrabold text-olive-950">
                      {formatINR(displayPrice)}
                    </span>

                    {discount && displayMrp && (
                      <span className="text-base price-numeric text-olive-500 line-through">
                        MRP {formatINR(displayMrp)}
                      </span>
                    )}

                    {discount && (
                      <span className="text-xs font-bold text-terracotta-700 bg-terracotta-50 px-2.5 py-1 rounded-full border border-terracotta-200 price-numeric">
                        Save {formatINR(discount.amount)} ({discount.percent}% OFF)
                      </span>
                    )}
                  </div>
                );
              })() : <p className="text-sm leading-6 text-espresso-600">No verified price is available for this product yet. Open a retailer listing below to check the current price and availability.</p>}

              {/* Action Buttons: Wishlist, Price Alert, Assistant, Share */}
              <div className="pt-2 flex flex-wrap gap-2.5">
                <OfficialProductLink product={product} className="rounded-xl border border-rose-200 bg-white px-4 py-2.5 hover:bg-rose-50" />
                <button
                  type="button"
                  onClick={() => toggleWishlist(product.id)}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center space-x-2 transition-all border ${wishlisted
                      ? 'bg-terracotta-50 text-terracotta-700 border-terracotta-300'
                      : 'bg-white hover:bg-ivory-100 text-olive-800 border-olive-200'
                    }`}
                >
                  <Heart className={`w-4 h-4 ${wishlisted ? 'fill-terracotta-500 text-terracotta-500' : ''}`} />
                  <span>{wishlisted ? 'Saved in Wishlist' : 'Add to Wishlist'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsTrackerModalOpen(true)}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center space-x-2 transition-all border ${isTracked
                      ? 'bg-olive-50 text-olive-800 border-olive-300'
                      : 'bg-olive-800 hover:bg-olive-950 text-ivory border-olive-900'
                    }`}
                >
                  <Bell className="w-4 h-4" />
                  <span>
                    {isTracked ? `Tracking (${formatINR(trackingRecord?.targetPrice)})` : 'Set Price-Drop Alert'}
                  </span>
                </button>

                {isBeautyProduct && <button
                  type="button"
                  onClick={() => setIsAssistantOpen(true)}
                  className="px-4 py-2.5 rounded-xl bg-ivory-200 hover:bg-ivory-300 text-olive-900 border border-olive-200 text-xs font-bold flex items-center space-x-1.5 transition-colors"
                >
                  <Bot className="w-4 h-4 text-terracotta-600" />
                  <span>Ask Assistant</span>
                </button>}

                <button
                  type="button"
                  onClick={handleShare}
                  className="px-3.5 py-2.5 rounded-xl bg-white hover:bg-ivory-100 text-olive-700 border border-olive-200 text-xs font-semibold flex items-center space-x-1.5 transition-colors"
                  title="Copy shareable link"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{copiedUrl ? 'Copied URL!' : 'Share'}</span>
                </button>
              </div>
            </div>

            {/* Description */}
            <p className="text-sm text-espresso-700 leading-relaxed">
              {product.description}
            </p>

            {/* Suitability Pills */}
            <div className="flex flex-wrap gap-2 text-xs">
              {product.skinType && (
                <div className="px-3 py-1.5 rounded-xl bg-sage-50 border border-sage-200 text-sage-800">
                  <strong>Skin Suitability:</strong> {product.skinType}
                </div>
              )}
              {product.finish && (
                <div className="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800">
                  <strong>Finish / Texture:</strong> {product.finish}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Multi-Retailer Local Price Comparison */}
        <LiveRetailerPriceComparison
          key={product.id}
          onOffersResolved={offers => setResolvedOffers({id: product.id, offers})}
          product={product}
          productId={product.id}
          slug={product.slug || slugOrId || ''}
          productName={product.name}
          brand={product.brand}
          targetVariant={product.quantity}
          fallbackOffers={baseProduct?.storeOffers ?? []}
        />

        {/* Phase 5: 7/30/90-day Stored Price History */}
        <PriceHistoryPanel productId={product.id} productName={product.name} />

        {/* Beauty-specific guidance is hidden for products from other shopping categories. */}
        {isBeautyProduct && <BeautyUsageGuide product={product} />}

        {/* Cheapest Alternative Recommendation */}
        {matchedDupe && (
          <section className="pt-2">
            <div className="rounded-3xl bg-gradient-to-r from-champagne-100/70 to-rose-100/70 border border-champagne-300 p-6 flex flex-col sm:flex-row items-center justify-between gap-5">
              <div className="flex items-center space-x-3.5">
                <Sparkles className="w-7 h-7 text-champagne-600 shrink-0" />
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-espresso-800 block">
                    Cheapest Alternative Available
                  </span>
                  <p className="text-xs text-espresso-800 mt-0.5 price-numeric">
                    Save {formatINR(matchedDupe.priceDifference)} ({matchedDupe.percentageSaved}% savings) with {matchedDupe.similarityScore}% formula similarity.
                  </p>
                  <p className="text-[11px] text-espresso-600 italic mt-0.5">
                    {matchedDupe.similarityExplanation}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  const altId = product.id === matchedDupe.originalProductId
                    ? matchedDupe.alternativeProductId
                    : matchedDupe.originalProductId;
                  const altProd = PRODUCTS_DATA.find((p) => p.id === altId);
                  if (altProd) {
                    navigate(`/product/${altProd.slug || altProd.id}`);
                  }
                }}
                className="px-5 py-2.5 rounded-xl bg-espresso-800 hover:bg-espresso-950 text-ivory text-xs font-bold tracking-wide transition-colors shrink-0"
              >
                View Alternative ↗
              </button>
            </div>
          </section>
        )}

        {/* Beauty review sources apply only to beauty catalogue products. */}
        {isBeautyProduct && <ReviewIntelligenceHub product={product} />}
      </div>

      {/* Target Price Tracking Modal */}
      <PriceTrackingModal
        isOpen={isTrackerModalOpen}
        onClose={() => setIsTrackerModalOpen(false)}
        product={product}
        existingRecord={trackingRecord}
        onSaveTarget={(target, note) => startTracking(product.id, target, note)}
        onRemoveTracking={() => stopTracking(product.id)}
      />

      {/* Phase 6: Local Rule-Based Beauty Assistant Drawer */}
      {isAssistantOpen && (
        <Suspense fallback={null}>
          <BeautyAssistantDrawer
            isOpen={isAssistantOpen}
            onClose={() => setIsAssistantOpen(false)}
            focusedProduct={product}
          />
        </Suspense>
      )}
    </div>
  );
};

