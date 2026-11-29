import { useState } from 'react';
import { BeautyDupesSection } from '@/components/home/BeautyDupesSection';
import { BestDealsSection } from '@/components/home/BestDealsSection';
import { EditorialVideoSection } from '@/components/home/EditorialVideoSection';
import { FaqAccordionSection } from '@/components/home/FaqAccordionSection';
import { HeroSection } from '@/components/home/HeroSection';
import { IngredientStorySection } from '@/components/home/IngredientStorySection';
import { NewsletterSection } from '@/components/home/NewsletterSection';
import { PopularProductsSection } from '@/components/home/PopularProductsSection';
import { ProductCategoriesSection } from '@/components/home/ProductCategoriesSection';
import { PromotionalBanners } from '@/components/home/PromotionalBanners';
import { TestimonialsSection } from '@/components/home/TestimonialsSection';
import { ProductQuickModal } from '@/components/ProductQuickModal';
import type { Product } from '@/types';

export function HomePage() {
  const [quickProduct, setQuickProduct] = useState<Product | null>(null);

  return (
    <>
      <HeroSection />
      <PromotionalBanners />
      <PopularProductsSection onQuickView={setQuickProduct} />
      <ProductCategoriesSection />
      <IngredientStorySection />
      <EditorialVideoSection />
      <BestDealsSection onQuickView={setQuickProduct} />
      <BeautyDupesSection />
      <TestimonialsSection />
      <FaqAccordionSection />
      <NewsletterSection />
      <ProductQuickModal product={quickProduct} onClose={() => setQuickProduct(null)} />
    </>
  );
}
