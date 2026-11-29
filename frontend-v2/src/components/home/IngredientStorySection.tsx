import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ArrowUpRight, FlaskConical } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCatalogue } from '@/context/contextObjects';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { formatINR, getProductPath } from '@/services/catalogService';

gsap.registerPlugin(ScrollTrigger);

const ACTIVE_STORIES = [
  {
    id: 'niacinamide',
    name: 'Niacinamide (Vitamin B3)',
    concentration: '5% – 10% Clinical Range',
    summary:
      'Refines visible pores, balances excess sebum, and fortifies the lipid barrier without sensitizing reactive skin.',
    matchKeyword: 'Niacinamide',
  },
  {
    id: 'hyaluronic',
    name: 'Multi-Molecular Hyaluronic Acid',
    concentration: '1.5% – 2% Hydration Complex',
    summary:
      'Draws moisture across surface and deeper epidermal layers for supple bounce and cushioned barrier comfort.',
    matchKeyword: 'Hyaluronic',
  },
  {
    id: 'ceramides',
    name: 'Bio-Identical Ceramides',
    concentration: '3:1:1 Lipid Ratio',
    summary:
      'Restores compromised skin barriers after exfoliating acids or retinoids, locking in hydration overnight.',
    matchKeyword: 'Ceramide',
  },
  {
    id: 'salicylic',
    name: 'Encapsulated Salicylic Acid',
    concentration: '1% – 2% BHA',
    summary:
      'Oil-soluble beta hydroxy acid that decongests pores gently while keeping surface texture calm and even.',
    matchKeyword: 'Salicylic',
  },
];

export function IngredientStorySection() {
  const { products } = useCatalogue();
  const [activeIdx, setActiveIdx] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (reducedMotion || !sectionRef.current) return;
    const ctx = gsap.context(() => {
      gsap.from('.ingredient-card', {
        y: 26,
        opacity: 0,
        duration: 0.6,
        stagger: 0.1,
        ease: 'power2.out',
        scrollTrigger: {
          trigger: sectionRef.current,
          start: 'top 75%',
          once: true,
        },
      });
    }, sectionRef);
    return () => ctx.revert();
  }, [reducedMotion]);

  const currentStory = ACTIVE_STORIES[activeIdx];
  const matchingProducts = products
    .filter((p) =>
      p.keyIngredients.some((ing) =>
        ing.toLowerCase().includes(currentStory.matchKeyword.toLowerCase())
      )
    )
    .slice(0, 2);

  return (
    <section ref={sectionRef} className="bg-[#F5F0EB] py-16 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-6">
            <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-[0.18em] text-[#49353D] uppercase">
              <FlaskConical className="h-4 w-4" />
              Ingredient &amp; Formula Storytelling
            </div>
            <h2 className="font-editorial mt-3 text-4xl leading-tight font-medium text-[#242124] sm:text-5xl">
              Decode what is inside the bottle before comparing price.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-[#242124]/75">
              Select a hero active to inspect how it supports your skin barrier and see verified
              products in our catalog containing that formulation.
            </p>

            <div className="mt-8 space-y-3">
              {ACTIVE_STORIES.map((story, idx) => {
                const isSelected = idx === activeIdx;
                return (
                  <button
                    key={story.id}
                    type="button"
                    onClick={() => setActiveIdx(idx)}
                    className={`ingredient-card w-full rounded-2xl border p-4 text-left transition-all ${
                      isSelected
                        ? 'border-[#49353D] bg-[#FFFCFA] shadow-md'
                        : 'border-[#49353D]/12 bg-[#FFFCFA]/60 hover:bg-[#FFFCFA]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-editorial text-xl font-medium text-[#242124]">
                        {story.name}
                      </span>
                      <span className="rounded-full bg-[#E5D7D3] px-2.5 py-0.5 text-[11px] font-medium text-[#49353D]">
                        {story.concentration}
                      </span>
                    </div>
                    {isSelected && (
                      <p className="mt-2 text-xs leading-relaxed text-[#242124]/75">
                        {story.summary}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Panel: Matching Real Formulations */}
          <div className="lg:col-span-6">
            <div className="rounded-[28px] border border-[#49353D]/15 bg-[#FFFCFA] p-6 sm:p-8">
              <p className="text-xs font-semibold tracking-[0.16em] text-[#49353D] uppercase">
                Formulations Featuring {currentStory.matchKeyword}
              </p>
              <div className="mt-6 space-y-4">
                {matchingProducts.map((item) => (
                  <Link
                    key={item.id}
                    to={getProductPath(item)}
                    className="flex items-center gap-4 rounded-2xl border border-[#49353D]/10 bg-[#F5F0EB]/65 p-4 transition hover:border-[#49353D]/35"
                  >
                    <img
                      src={item.image}
                      alt={item.name}
                      loading="lazy"
                      className="h-20 w-20 shrink-0 rounded-xl bg-[#FFFCFA] object-contain p-2"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold tracking-wider text-[#49353D] uppercase">
                        {item.brand}
                      </p>
                      <h3 className="font-editorial truncate text-xl font-medium text-[#242124]">
                        {item.name}
                      </h3>
                      <p className="mt-1 text-xs text-[#242124]/65">
                        {item.keyIngredients.slice(0, 3).join(' · ')}
                      </p>
                      <div className="mt-2 flex items-center justify-between">
                        <span className="text-sm font-semibold text-[#242124] tabular-nums">
                          From {formatINR(item.price)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#49353D]">
                          Compare
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
