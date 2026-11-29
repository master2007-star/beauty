import { motion } from 'motion/react';
import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useCatalogue } from '@/context/contextObjects';
import { getCategories } from '@/services/catalogService';

export function ProductCategoriesSection() {
  const categories = getCategories().slice(0, 8);
  const { products } = useCatalogue();

  return (
    <section className="bg-[#FFFCFA] py-16 sm:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold tracking-[0.18em] text-[#49353D] uppercase">
            Curated Aisles
          </p>
          <h2 className="font-editorial mt-2 text-4xl font-medium text-[#242124] sm:text-5xl">
            Shop by Category
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-[#242124]/70">
            Browse verified formulations across skincare, complexion, haircare, and body rituals.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {categories.map((cat, idx) => {
            const count = products.filter((p) => p.subcategory === cat.name).length;
            return (
              <motion.div
                key={cat.name}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.45, delay: idx * 0.06 }}
              >
                <Link
                  to={`/discover?category=${cat.category}&q=${encodeURIComponent(cat.name)}`}
                  className="group relative flex flex-col overflow-hidden rounded-[24px] border border-[#49353D]/12 bg-[#F5F0EB] transition-all duration-300 hover:-translate-y-1 hover:shadow-lg"
                >
                  <div className="aspect-[4/3] overflow-hidden bg-[#E5D7D3]/45">
                    <img
                      src={cat.image}
                      alt={cat.name}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                  </div>
                  <div className="flex items-center justify-between p-5">
                    <div>
                      <h3 className="font-editorial text-2xl font-medium text-[#242124]">
                        {cat.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-[#242124]/65 tabular-nums">
                        {count > 0 ? `${count} compared` : `${cat.itemCount} tracked`}
                      </p>
                    </div>
                    <span className="flex h-9 w-9 items-center justify-center rounded-full border border-[#49353D]/20 bg-[#FFFCFA] text-[#49353D] transition-colors group-hover:bg-[#49353D] group-hover:text-[#FFFCFA]">
                      <ArrowUpRight className="h-4 w-4" />
                    </span>
                  </div>
                </Link>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
