import { motion } from 'motion/react';
import { BadgeCheck, Star } from 'lucide-react';
import { getEditorialReviews } from '@/services/catalogService';

export function TestimonialsSection() {
  const reviews = getEditorialReviews().slice(0, 3);

  return (
    <section className="bg-[#FFFCFA] py-16 sm:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold tracking-[0.18em] text-[#49353D] uppercase">
            Verified Buyer Notes
          </p>
          <h2 className="font-editorial mt-2 text-4xl font-medium text-[#242124] sm:text-5xl">
            From the Community
          </h2>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
          {reviews.map((review, idx) => (
            <motion.blockquote
              key={review.id}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.45, delay: idx * 0.08 }}
              className="flex flex-col justify-between rounded-[24px] border border-[#49353D]/12 bg-[#F5F0EB]/65 p-6"
            >
              <div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1">
                    {Array.from({ length: Math.round(review.rating) }).map((_, i) => (
                      <Star
                        key={i}
                        className="h-3.5 w-3.5 fill-[#49353D] text-[#49353D]"
                      />
                    ))}
                  </div>
                  <span className="rounded-full bg-[#FFFCFA] px-2.5 py-0.5 text-[11px] font-medium text-[#49353D]">
                    {review.platform}
                  </span>
                </div>

                <h3 className="font-editorial mt-4 text-2xl font-medium text-[#242124]">
                  “{review.title}”
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#242124]/75">
                  {review.comment}
                </p>
              </div>

              <footer className="mt-6 flex items-center justify-between border-t border-[#49353D]/10 pt-4 text-xs text-[#242124]/70">
                <div>
                  <span className="font-semibold text-[#242124]">{review.author}</span>
                  {review.skinType && <span> · {review.skinType} skin</span>}
                </div>
                {review.verifiedBuyer && (
                  <span className="inline-flex items-center gap-1 text-[#49353D]">
                    <BadgeCheck className="h-3.5 w-3.5" />
                    Verified
                  </span>
                )}
              </footer>
            </motion.blockquote>
          ))}
        </div>
      </div>
    </section>
  );
}
