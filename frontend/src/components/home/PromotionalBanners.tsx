import { motion } from 'motion/react';
import { ArrowRight, BadgePercent, FlaskConical, LineChart, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';

const PILLARS = [
  {
    icon: ShieldCheck,
    title: 'Multi-Merchant Transparency',
    body: 'Side-by-side prices across Nykaa, Tira, Purplle, Amazon India & Myntra.',
  },
  {
    icon: LineChart,
    title: 'Verified Price History',
    body: 'Spot real 30-day lows before clicking through to checkout.',
  },
  {
    icon: FlaskConical,
    title: 'Active-Ingredient Parity',
    body: 'Compare luxury serums with clinical-grade affordable alternatives.',
  },
  {
    icon: BadgePercent,
    title: 'Zero Fabricated Discounts',
    body: 'Every discount badge is computed directly from verified MRP and offer data.',
  },
];

export function PromotionalBanners() {
  return (
    <section className="bg-[#FFFCFA] py-14 sm:py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* 4-Pillar Editorial Strip */}
        <div className="grid grid-cols-1 gap-6 rounded-[24px] border border-[#49353D]/12 bg-[#F5F0EB]/65 p-6 sm:grid-cols-2 lg:grid-cols-4 lg:p-8">
          {PILLARS.map((pillar, idx) => {
            const Icon = pillar.icon;
            return (
              <motion.div
                key={pillar.title}
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4, delay: idx * 0.06 }}
                className="flex items-start gap-3.5"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E5D7D3] text-[#49353D]">
                  <Icon className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#242124]">{pillar.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#242124]/70">{pillar.body}</p>
                </div>
              </motion.div>
            );
          })}
        </div>

        {/* 2-Column Chalant Promotional Banners */}
        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
            className="flex flex-col justify-between rounded-[28px] bg-[#E5D7D3]/60 p-8 sm:p-10"
          >
            <div>
              <span className="text-xs font-semibold tracking-[0.16em] text-[#49353D] uppercase">
                Curated Price Drops
              </span>
              <h2 className="font-editorial mt-3 text-3xl font-medium text-[#242124] sm:text-4xl">
                Best verified offers, ranked by real savings.
              </h2>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-[#242124]/75">
                Filter in-stock skincare and beauty essentials currently trading below their
                standard retail MRP.
              </p>
            </div>
            <div className="mt-7">
              <Link
                to="/deals"
                className="inline-flex items-center gap-2 rounded-full bg-[#49353D] px-6 py-3 text-xs font-semibold tracking-wide text-[#FFFCFA] transition-opacity hover:opacity-90"
              >
                Shop Verified Deals
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.08 }}
            className="flex flex-col justify-between rounded-[28px] bg-[#49353D] p-8 text-[#FFFCFA] sm:p-10"
          >
            <div>
              <span className="text-xs font-semibold tracking-[0.16em] text-[#E5D7D3] uppercase">
                Formulation Intelligence
              </span>
              <h2 className="font-editorial mt-3 text-3xl font-medium sm:text-4xl">
                Luxury textures, clinical-grade dupes.
              </h2>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-[#E5D7D3]/85">
                Compare active ingredients, key percentages, and per-milliliter cost between cult
                icons and smart alternatives.
              </p>
            </div>
            <div className="mt-7">
              <Link
                to="/dupes"
                className="inline-flex items-center gap-2 rounded-full bg-[#FFFCFA] px-6 py-3 text-xs font-semibold tracking-wide text-[#242124] transition-colors hover:bg-[#E5D7D3]"
              >
                Explore Beauty Dupes
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
