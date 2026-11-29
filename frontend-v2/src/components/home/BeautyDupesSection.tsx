import { motion } from 'motion/react';
import { ArrowRight, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatINR, getDupes } from '@/services/catalogService';

export function BeautyDupesSection() {
  const dupes = getDupes().slice(0, 3);

  return (
    <section className="bg-[#F5F0EB] py-16 sm:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-end">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-[0.18em] text-[#49353D] uppercase">
              <Sparkles className="h-4 w-4" />
              Active-Ingredient Parity
            </div>
            <h2 className="font-editorial mt-2 text-4xl font-medium text-[#242124] sm:text-5xl">
              Editorial Beauty Dupes
            </h2>
            <p className="mt-2 max-w-xl text-sm text-[#242124]/70">
              Verified side-by-side comparisons between prestige icons and smart, accessible
              formulations.
            </p>
          </div>

          <Link
            to="/dupes"
            className="inline-flex items-center gap-2 rounded-full border border-[#49353D]/25 bg-[#FFFCFA] px-5 py-2.5 text-xs font-semibold text-[#242124] transition-colors hover:bg-[#49353D] hover:text-[#FFFCFA]"
          >
            All Beauty Dupes
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-3">
          {dupes.map((dupe, idx) => (
            <motion.article
              key={dupe.id}
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.45, delay: idx * 0.08 }}
              className="flex flex-col justify-between rounded-[24px] border border-[#49353D]/12 bg-[#FFFCFA] p-6"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-[#E5D7D3] px-3 py-1 text-[11px] font-semibold text-[#49353D] tabular-nums">
                    {dupe.similarityScore}% Formula Match
                  </span>
                  {dupe.priceDifference > 0 && (
                    <span className="text-xs font-semibold text-[#49353D] tabular-nums">
                      Save {formatINR(dupe.priceDifference)} ({dupe.percentageSaved}%)
                    </span>
                  )}
                </div>

                <div className="mt-5 grid grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-[#F5F0EB]/75 p-3">
                    <p className="text-[10px] font-semibold tracking-wider text-[#242124]/55 uppercase">
                      Prestige
                    </p>
                    <p className="mt-1 truncate text-xs font-semibold text-[#49353D]">
                      {dupe.originalProduct.brand}
                    </p>
                    <p className="font-editorial mt-0.5 line-clamp-2 text-base font-medium text-[#242124]">
                      {dupe.originalProduct.name}
                    </p>
                    <p className="mt-2 text-sm font-semibold text-[#242124]/70 line-through tabular-nums">
                      {formatINR(dupe.originalProduct.price)}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-[#49353D]/25 bg-[#E5D7D3]/30 p-3">
                    <p className="text-[10px] font-semibold tracking-wider text-[#49353D] uppercase">
                      Smart Dupe
                    </p>
                    <p className="mt-1 truncate text-xs font-semibold text-[#49353D]">
                      {dupe.alternativeProduct.brand}
                    </p>
                    <p className="font-editorial mt-0.5 line-clamp-2 text-base font-medium text-[#242124]">
                      {dupe.alternativeProduct.name}
                    </p>
                    <p className="mt-2 text-sm font-bold text-[#49353D] tabular-nums">
                      {formatINR(dupe.alternativeProduct.price)}
                    </p>
                  </div>
                </div>

                <p className="mt-4 text-xs leading-relaxed text-[#242124]/75">
                  {dupe.similarityExplanation}
                </p>
              </div>

              <div className="mt-5 flex flex-wrap gap-1.5 border-t border-[#49353D]/10 pt-4">
                {dupe.keySharedIngredients.slice(0, 3).map((ing) => (
                  <span
                    key={ing}
                    className="rounded-full bg-[#F5F0EB] px-2.5 py-1 text-[11px] text-[#242124]/80"
                  >
                    {ing}
                  </span>
                ))}
              </div>
            </motion.article>
          ))}
        </div>
      </div>
    </section>
  );
}
