import type { Product } from '../types';
// Discovery identities only. Sources reviewed 2026-12-10; never seed selling prices or stock.
const entries = [
  ['minimalist-spf50-50g','Minimalist','Multi-Vitamin SPF 50 Sunscreen','50 g','https://beminimalist.co/products/multi-vitamin-spf-50'],
  ['minimalist-fluid-spf50-50ml','Minimalist','Light Fluid SPF 50 Sunscreen','50 ml','https://beminimalist.co/products/light-fluid-spf-50-sunscreen'],
  ['aqualogica-glow-50g','Aqualogica','Glow+ Dewy Gel Sunscreen SPF 50+','50 g','https://aqualogica.in/products/glow-dewy-sunscreen-50g'],
  ['reequil-matte-50g',"Re’equil",'Ultra Matte Dry Touch Sunscreen SPF 50','50 g','https://www.nykaa.com/re-equil-ultra-matte-dry-touch-sunscreen-gel-spf-50/p/8425811'],
  ['foxtale-matte-50ml','Foxtale','Ultra Matte Sunscreen SPF 50','50 ml','https://foxtale.in/products/matte-finish-sunscreen'],
  ['foxtale-dewy-50ml','Foxtale','Dewy Finish Sunscreen SPF 50','50 ml','https://foxtale.in/products/spf-50-dewy-finish-sunscreen'],
];
export const DISCOVERY_PRODUCTS: Product[] = entries.map(([id,brand,name,quantity,url])=>({
  id,slug:id,brand,name,quantity,brandTier:'Affordable',category:'skincare',subcategory:'Sunscreen',price:0,
  image:'',officialUrl:url,officialUrlKind:url.includes('nykaa')?'retailer':'brand',priceStatus:'unavailable',
  description:`Explore ${brand} ${name}. Prices and stock are shown only after a retailer verifies the exact ${quantity} variant.`,
  keyIngredients:[],howToUse:{routine:'AM',stepNumber:1,instructions:'Follow the directions on the product packaging.'},
  storeOffers:[],
}));
