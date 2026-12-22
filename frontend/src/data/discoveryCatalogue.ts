import type { Product } from '../types';

// Broad searchable index. These are discovery records with indicative baseline
// values only: no retailer offers, live prices, ratings, or verified ingredients.
const brands = [
  'Minimalist', 'Plum', 'Mamaearth', 'Aqualogica', 'Foxtale', 'WishCare',
  'The Derma Co', 'Dot & Key', 'Dr. Sheth’s', 'Deconstruct', 'Re’equil',
  'Lakme', 'Maybelline', 'Kay Beauty', 'Nykaa Cosmetics', 'Sugar Cosmetics',
  'Good Vibes', 'Pilgrim', 'WOW Skin Science', 'Indulekha',
];
const categories = [
  ['Sunscreen', 'skincare', 'SPF 50 daily sun protection', '50 g', 449],
  ['Serums', 'skincare', 'daily face serum', '30 ml', 599],
  ['Moisturiser', 'skincare', 'hydrating face moisturiser', '50 g', 399],
  ['Face Wash', 'skincare', 'gentle daily face cleanser', '100 ml', 299],
  ['Toners', 'skincare', 'face toner', '150 ml', 349],
  ['Lipstick', 'makeup', 'lip colour lipstick', '3.5 g', 599],
  ['Foundation', 'makeup', 'liquid foundation', '30 ml', 799],
  ['Haircare', 'haircare', 'shampoo for everyday hair care', '200 ml', 399],
  ['Body Care', 'bodycare', 'body lotion moisturiser', '200 ml', 349],
  ['Lip Care', 'skincare', 'lip balm lip care', '10 g', 199],
] as const;

export const DISCOVERY_CATALOGUE: Product[] = brands.flatMap((brand, brandIndex) =>
  categories.map(([subcategory, category, descriptor, quantity, baseline], categoryIndex) => {
    const id = `discovery-${String(brandIndex * categories.length + categoryIndex + 1).padStart(3, '0')}`;
    const name = `${brand} ${descriptor}`;
    return {
      id, slug: id, name, brand, brandTier: 'Affordable', category,
      subcategory, quantity, price: baseline, cataloguePrice: baseline,
      priceStatus: 'unavailable', image: '/images/products/prod-01.webp',
      description: `Catalogue discovery entry for ${name}. ₹${baseline} is an indicative baseline only, not a current retailer price. Product details and availability have not been independently verified.`,
      keyIngredients: [],
      howToUse: { routine: 'AM & PM', stepNumber: 1, instructions: 'Follow the manufacturer’s current product label.' },
      storeOffers: [],
    } as Product;
  }),
);
