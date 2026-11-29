import { Sparkles } from 'lucide-react';
import { formatINR, getDupes } from '@/services/catalogService';

export function DupesPage() {
  const dupes = getDupes();

  return (
    <div className="bg-[#F5F0EB] py-12 sm:py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-[0.18em] text-[#49353D] uppercase">
            <Sparkles className="h-4 w-4" />
            Formulation Intelligence
          </div>
          <h1 className="font-editorial mt-2 text-4xl font-medium text-[#242124] sm:text-5xl">
            Beauty Dupes Explorer
          </h1>
          <p className="mt-3 text-sm text-[#242124]/75">
            Side-by-side active-ingredient matches between luxury icons and high-value everyday
            alternatives.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-2">
          {dupes.map((dupe) => (
            <article
              key={dupe.id}
              className="rounded-[28px] border border-[#49353D]/12 bg-[#FFFCFA] p-6 sm:p-8"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-[#49353D] px-3 py-1 text-xs font-semibold text-[#FFFCFA] tabular-nums">
                  {dupe.similarityScore}% Formula Parity
                </span>
                {dupe.priceDifference > 0 && (
                  <span className="rounded-full bg-[#E5D7D3] px-3 py-1 text-xs font-semibold text-[#49353D] tabular-nums">
                    Save {formatINR(dupe.priceDifference)} ({dupe.percentageSaved}%)
                  </span>
                )}
              </div>

              <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-2xl bg-[#F5F0EB] p-4">
                  <p className="text-[11px] font-semibold tracking-wider text-[#242124]/55 uppercase">
                    Prestige Benchmark
                  </p>
                  <p className="mt-1 text-xs font-semibold text-[#49353D]">
                    {dupe.originalProduct.brand}
                  </p>
                  <h2 className="font-editorial mt-0.5 text-2xl font-medium text-[#242124]">
                    {dupe.originalProduct.name}
                  </h2>
                  <p className="mt-3 text-base font-semibold text-[#242124]/70 line-through tabular-nums">
                    {formatINR(dupe.originalProduct.price)}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#49353D]/25 bg-[#E5D7D3]/35 p-4">
                  <p className="text-[11px] font-semibold tracking-wider text-[#49353D] uppercase">
                    Verified Dupe
                  </p>
                  <p className="mt-1 text-xs font-semibold text-[#49353D]">
                    {dupe.alternativeProduct.brand}
                  </p>
                  <h2 className="font-editorial mt-0.5 text-2xl font-medium text-[#242124]">
                    {dupe.alternativeProduct.name}
                  </h2>
                  <p className="mt-3 text-lg font-bold text-[#49353D] tabular-nums">
                    {formatINR(dupe.alternativeProduct.price)}
                  </p>
                </div>
              </div>

              <p className="mt-5 text-sm leading-relaxed text-[#242124]/75">
                {dupe.similarityExplanation}
              </p>

              <div className="mt-5 flex flex-wrap gap-2 border-t border-[#49353D]/10 pt-4">
                {dupe.keySharedIngredients.map((ing) => (
                  <span
                    key={ing}
                    className="rounded-full bg-[#F5F0EB] px-3 py-1 text-xs font-medium text-[#242124]/80"
                  >
                    {ing}
                  </span>
                ))}
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
