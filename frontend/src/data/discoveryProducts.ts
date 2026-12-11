import type { Product } from '../types';
// Discovery identities and exact product photos only. Never seed selling prices or stock.
const entries = [
  ['minimalist-spf50-50g','Minimalist','Multi-Vitamin SPF 50 Sunscreen','50 g','https://beminimalist.co/products/multi-vitamin-spf-50','https://cdn.tirabeauty.com/v2/billowing-snowflake-434234/tira-p/wrkr/products/pictures/item/free/original/1002795/9p1Dql06WO-1002795_1.jpg'],
  ['minimalist-fluid-spf50-50ml','Minimalist','Light Fluid SPF 50 Sunscreen','50 ml','https://beminimalist.co/products/light-fluid-spf-50-sunscreen','https://cdn.tirabeauty.com/v2/billowing-snowflake-434234/tira-p/wrkr/products/pictures/item/free/original/1137434/yvBGAVlkVXP-1137434_1.jpg'],
  ['aqualogica-glow-50g','Aqualogica','Glow+ Dewy Gel Sunscreen SPF 50+','50 g','https://aqualogica.in/products/glow-dewy-sunscreen-50g','https://cdn.tirabeauty.com/v2/billowing-snowflake-434234/tira-p/wrkr/products/pictures/item/free/original/sRCGkv0oS-1079474_01.jpg'],
  ['reequil-matte-50g',"Re’equil",'Ultra Matte Dry Touch Sunscreen SPF 50','50 g','https://www.nykaa.com/re-equil-ultra-matte-dry-touch-sunscreen-gel-spf-50/p/8425811','https://cdn.tirabeauty.com/v2/billowing-snowflake-434234/tira-p/wrkr/products/pictures/item/free/original/xdIf4eLFe-995970_1.jpg'],
  ['foxtale-matte-50ml','Foxtale','Ultra Matte Sunscreen SPF 50','50 ml','https://foxtale.in/products/matte-finish-sunscreen','https://cdn.shopify.com/s/files/1/0609/6096/4855/files/MATTE_SUNSCREEN-01_2951d369-f1ff-4573-8867-7bf288a65c12.jpg?v=1789974918&width=750'],
  ['foxtale-dewy-50ml','Foxtale','Dewy Finish Sunscreen SPF 50','50 ml','https://foxtale.in/products/spf-50-dewy-finish-sunscreen','https://cdn.shopify.com/s/files/1/0609/6096/4855/files/DEWYSUNSCREEN_1.jpg?v=1785234012&width=750&quality=60'],
];
export const DISCOVERY_PRODUCTS: Product[] = entries.map(([id,brand,name,quantity,url,image])=>({
  id,slug:id,brand,name,quantity,brandTier:'Affordable',category:'skincare',subcategory:'Sunscreen',price:0,
  image,officialUrl:url,officialUrlKind:url.includes('nykaa')?'retailer':'brand',priceStatus:'unavailable',
  description:`Explore ${brand} ${name}. Prices and stock are shown only after a retailer verifies the exact ${quantity} variant.`,
  keyIngredients:[],howToUse:{routine:'AM',stepNumber:1,instructions:'Follow the directions on the product packaging.'},
  storeOffers:[],
}));
