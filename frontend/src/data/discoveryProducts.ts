import type { Product } from '../types';
import { detectQueryIntent } from '../lib/retailers';
import { discoveryIdentities } from '../../../worker/src/discovery';
export const DISCOVERY_PRODUCTS: Product[] = discoveryIdentities.map(([id,brand,name,quantity,url,image])=>({
  id,slug:id,brand,name,quantity:quantity || 'Size pending',brandTier:'Affordable',
  category:detectQueryIntent(name).category,subcategory:detectQueryIntent(name).subcategory,price:0,
  image:image || '',officialUrl:url,officialUrlKind:/nykaa|myntra|flipkart|amazon/.test(url)?'retailer':'brand',priceStatus:'unavailable',
  description:`Explore ${brand} ${name}. Prices and stock are shown only after a retailer verifies the exact variant.`,
  keyIngredients:[],howToUse:{routine:'AM',stepNumber:1,instructions:'Follow the directions on the product packaging.'},
  storeOffers:[],
}));
