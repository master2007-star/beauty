import { AnimatePresence, motion } from 'motion/react';
import { Minus, Plus } from 'lucide-react';
import { useState } from 'react';

const FAQS = [
  {
    q: 'How does PriceWise Beauty verify merchant prices?',
    a: 'We index verified retailer offers from Nykaa, Tira, Purplle, Amazon India, and Myntra. On any product comparison page, you can also trigger a live price refresh to check the latest available price and stock.',
  },
  {
    q: 'Do you sell products directly or add markups?',
    a: 'No. PriceWise Beauty is an independent comparison and formulation-intelligence platform. Clicking any merchant offer takes you directly to the retailer checkout page.',
  },
  {
    q: 'How are beauty dupes matched?',
    a: 'Dupes are curated by comparing shared key active ingredients, formulation roles, skin-type suitability, and verified cost per unit — never synthetic claims.',
  },
  {
    q: 'Can I track a product for price drops?',
    a: 'Yes. Save any product to your Wishlist and set a target price on the product comparison page or Wishlist dashboard to monitor drops.',
  },
];

export function FaqAccordionSection() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <section className="bg-[#F5F0EB] py-16 sm:py-20">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <div className="text-center">
          <p className="text-xs font-semibold tracking-[0.18em] text-[#49353D] uppercase">
            Clarity &amp; Trust
          </p>
          <h2 className="font-editorial mt-2 text-4xl font-medium text-[#242124] sm:text-5xl">
            Frequently Asked Questions
          </h2>
        </div>

        <div className="mt-10 divide-y divide-[#49353D]/15 rounded-[28px] border border-[#49353D]/12 bg-[#FFFCFA] px-6 sm:px-8">
          {FAQS.map((item, idx) => {
            const isOpen = openIdx === idx;
            return (
              <div key={item.q} className="py-5">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIdx(isOpen ? null : idx)}
                  className="flex w-full items-center justify-between gap-4 text-left"
                >
                  <span className="font-editorial text-xl font-medium text-[#242124] sm:text-2xl">
                    {item.q}
                  </span>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E5D7D3]/60 text-[#49353D]">
                    {isOpen ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  </span>
                </button>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.24 }}
                      className="overflow-hidden"
                    >
                      <p className="pt-3 pr-10 text-sm leading-relaxed text-[#242124]/75">
                        {item.a}
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
