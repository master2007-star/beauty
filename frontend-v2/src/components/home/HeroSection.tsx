import { motion } from 'motion/react';
import { ArrowRight, ArrowUpRight, ShieldCheck, Sparkles } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import { useCatalogue } from '@/context/contextObjects';
import { formatINR, getLowestOffer, getProductPath, getVerifiedDiscountPercent } from '@/services/catalogService';

const HeroSkincareScene = lazy(() => import('@/components/three/HeroSkincareScene'));

export function HeroSection() {
  const { products } = useCatalogue();
  const spotlight =
    products.find((p) => p.category === 'skincare' && p.isTrending && p.storeOffers.length >= 2) ??
    products[0];

  const lowestOffer = spotlight ? getLowestOffer(spotlight) : undefined;
  const discount = spotlight ? getVerifiedDiscountPercent(spotlight) : null;

  return (
    <section className="relative overflow-hidden border-b border-[#49353D]/12 bg-[#F5F0EB]">
      <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:px-8 lg:py-14">
        {/* Editorial Copy & CTAs */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          className="lg:col-span-6"
        >
          <div className="inline-flex items-center gap-2 rounded-full border border-[#49353D]/20 bg-[#FFFCFA] px-3.5 py-1.5 text-[11px] font-semibold tracking-[0.16em] text-[#49353D] uppercase">
            <Sparkles className="h-3.5 w-3.5" />
            Editorial Skincare Intelligence
          </div>

          <h1 className="font-editorial mt-5 text-4xl leading-[1.03] font-medium tracking-tight text-[#242124] sm:text-5xl lg:text-[62px]">
            Refined rituals,{' '}
            <span className="italic font-normal text-[#49353D]">verified</span> across every
            merchant.
          </h1>

          <p className="mt-6 max-w-xl text-base leading-relaxed text-[#242124]/75 sm:text-lg">
            Compare live skincare and beauty prices across Nykaa, Tira, Purplle, Amazon India, and
            Myntra. Discover active-matched dupes and track real historical lows before you buy.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Link
              to="/discover"
              className="inline-flex items-center gap-2 rounded-full bg-[#49353D] px-7 py-3.5 text-sm font-medium text-[#FFFCFA] transition-transform duration-200 hover:-translate-y-0.5"
            >
              Explore Skincare Catalog
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/dupes"
              className="inline-flex items-center gap-2 rounded-full border border-[#49353D]/25 bg-[#FFFCFA] px-7 py-3.5 text-sm font-medium text-[#242124] transition-colors hover:border-[#49353D] hover:bg-[#E5D7D3]/45"
            >
              View Beauty Dupes
            </Link>
          </div>

          <div className="mt-10 flex flex-wrap items-center gap-6 border-t border-[#49353D]/12 pt-6 text-xs text-[#242124]/70">
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#49353D]" />
              Verified merchant links only
            </span>
            <span className="tabular-nums">
              <strong className="font-semibold text-[#242124]">{products.length}+</strong> curated
              formulations
            </span>
            <span>Real INR comparison</span>
          </div>
        </motion.div>

        {/* Visual Stage: Lazy 3D Serum Bottle + Shoppable Spotlight */}
        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.8, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
          className="relative lg:col-span-6"
        >
          <div className="relative aspect-[4/3.6] max-h-[480px] w-full">
            <Suspense
              fallback={
                <div className="flex h-full w-full items-center justify-center rounded-[28px] bg-[#E5D7D3]/45">
                  <img
                    src={spotlight?.image}
                    alt={spotlight?.name ?? 'Skincare spotlight'}
                    className="h-3/4 w-3/4 object-contain"
                  />
                </div>
              }
            >
              <HeroSkincareScene
                fallbackImage={spotlight?.image}
                fallbackAlt={spotlight?.name}
              />
            </Suspense>

            {/* Shoppable Spotlight Card */}
            {spotlight && (
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.35 }}
                className="absolute bottom-4 right-4 left-4 sm:left-auto sm:w-80"
              >
                <Link
                  to={getProductPath(spotlight)}
                  className="flex items-center gap-3.5 rounded-2xl border border-[#49353D]/15 bg-[#FFFCFA]/95 p-3.5 shadow-xl backdrop-blur-md transition-transform hover:-translate-y-0.5"
                >
                  <img
                    src={spotlight.image}
                    alt={spotlight.name}
                    className="h-14 w-14 shrink-0 rounded-xl bg-[#F5F0EB] object-contain p-1.5"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-semibold tracking-[0.14em] text-[#49353D] uppercase">
                      {spotlight.brand}
                    </p>
                    <p className="truncate font-editorial text-base font-medium text-[#242124]">
                      {spotlight.name}
                    </p>
                    <div className="mt-0.5 flex items-center gap-2 text-xs">
                      <span className="font-semibold text-[#242124] tabular-nums">
                        {formatINR(lowestOffer?.price ?? spotlight.price)}
                      </span>
                      {discount !== null && (
                        <span className="rounded-full bg-[#E5D7D3] px-2 py-0.5 text-[10px] font-semibold text-[#49353D] tabular-nums">
                          -{discount}%
                        </span>
                      )}
                      <span className="ml-auto inline-flex items-center gap-0.5 text-[11px] font-medium text-[#49353D]">
                        Compare
                        <ArrowUpRight className="h-3 w-3" />
                      </span>
                    </div>
                  </div>
                </Link>
              </motion.div>
            )}
          </div>
        </motion.div>
      </div>
    </section>
  );
}
