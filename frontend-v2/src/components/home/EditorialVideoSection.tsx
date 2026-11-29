import { motion } from 'motion/react';
import { Pause, Play } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCatalogue } from '@/context/contextObjects';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { getProductPath } from '@/services/catalogService';

const RITUAL_CHAPTERS = [
  {
    step: '01 · Cleanse & Prep',
    title: 'Soft-barrier hydration without stripping',
    note: 'Lightweight gel-to-milk textures preserve natural skin pH before actives.',
  },
  {
    step: '02 · Target Actives',
    title: 'Concentrated drops, layered with intention',
    note: 'Water-light serums absorb cleanly so SPF and moisturizer sit smoothly.',
  },
  {
    step: '03 · Seal & Protect',
    title: 'Breathable ceramide veil & broad-spectrum SPF',
    note: 'Zero white cast, satin finish — verified across multiple retailers.',
  },
];

export function EditorialVideoSection() {
  const [playing, setPlaying] = useState(true);
  const [chapterIdx, setChapterIdx] = useState(0);
  const reducedMotion = useReducedMotion();
  const { products } = useCatalogue();
  const featured = products.find((p) => p.category === 'skincare') ?? products[0];

  const isAnimating = playing && !reducedMotion;

  return (
    <section className="bg-[#242124] py-16 text-[#F5F0EB] sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          {/* Interactive Editorial Motion Canvas */}
          <div className="relative overflow-hidden rounded-[28px] border border-[#E5D7D3]/15 bg-[#49353D]/35 p-8 lg:col-span-7">
            <div className="relative flex aspect-[16/10] items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br from-[#49353D] via-[#242124] to-[#49353D]/80">
              <motion.div
                animate={
                  isAnimating
                    ? { scale: [1, 1.06, 1], rotate: [0, 1.5, 0] }
                    : { scale: 1, rotate: 0 }
                }
                transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }}
                className="flex h-full w-full items-center justify-center p-8"
              >
                {featured && (
                  <img
                    src={featured.image}
                    alt={featured.name}
                    loading="lazy"
                    className="max-h-full max-w-full rounded-2xl object-contain drop-shadow-[0_24px_48px_rgba(0,0,0,0.45)]"
                  />
                )}
              </motion.div>

              <button
                type="button"
                onClick={() => setPlaying((prev) => !prev)}
                aria-label={playing ? 'Pause editorial ritual showcase' : 'Play editorial ritual showcase'}
                className="absolute bottom-4 left-4 inline-flex items-center gap-2 rounded-full bg-[#FFFCFA]/90 px-4 py-2 text-xs font-semibold text-[#242124] backdrop-blur-sm transition hover:bg-[#FFFCFA]"
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {playing ? 'Pause Reel' : 'Play Reel'}
              </button>

              <span className="absolute right-4 top-4 rounded-full border border-[#E5D7D3]/30 bg-[#242124]/70 px-3 py-1 text-[11px] tracking-wider text-[#E5D7D3] uppercase">
                {RITUAL_CHAPTERS[chapterIdx].step}
              </span>
            </div>
          </div>

          {/* Right Editorial Narrative */}
          <div className="lg:col-span-5">
            <p className="text-xs font-semibold tracking-[0.18em] text-[#E5D7D3] uppercase">
              Texture &amp; Application Reel
            </p>
            <h2 className="font-editorial mt-3 text-4xl font-medium text-[#FFFCFA] sm:text-5xl">
              Rituals designed for daily clarity.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-[#E5D7D3]/80">
              {RITUAL_CHAPTERS[chapterIdx].note}
            </p>

            <div className="mt-7 space-y-2.5">
              {RITUAL_CHAPTERS.map((chap, idx) => (
                <button
                  key={chap.step}
                  type="button"
                  onClick={() => setChapterIdx(idx)}
                  className={`w-full rounded-2xl border px-4 py-3 text-left transition ${
                    idx === chapterIdx
                      ? 'border-[#E5D7D3]/50 bg-[#49353D]/60 text-[#FFFCFA]'
                      : 'border-[#E5D7D3]/15 bg-transparent text-[#E5D7D3]/70 hover:border-[#E5D7D3]/35'
                  }`}
                >
                  <p className="text-[11px] font-semibold tracking-wider uppercase">{chap.step}</p>
                  <p className="font-editorial mt-0.5 text-lg">{chap.title}</p>
                </button>
              ))}
            </div>

            {featured && (
              <Link
                to={getProductPath(featured)}
                className="mt-7 inline-flex items-center rounded-full bg-[#FFFCFA] px-6 py-3 text-xs font-semibold tracking-wide text-[#242124] transition hover:bg-[#E5D7D3]"
              >
                Inspect Featured Formula
              </Link>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
