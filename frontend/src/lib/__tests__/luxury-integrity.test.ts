import { describe, it, expect } from 'vitest';
import { isVerifiedLiveOffer, isDirectProductUrl, getVerifiedLowestOffer } from '../validation';
import { DISCOVERY_PRODUCTS } from '../../data/discoveryProducts';
import { PRODUCTS_DATA } from '../../data/products';
import { searchProductsLocal } from '../matching';
import { convertWorkerSearchProduct } from '../searchEngine';
import type { RetailerOffer } from '../../types';
const offer: RetailerOffer = {storeId:'nykaa',storeName:'Nykaa',price:499,inStock:true,shippingFee:null,deliveryDays:'Check retailer',purchaseUrl:'https://www.nykaa.com/sunscreen/p/12345',sourceType:'verified_live',verificationStatus:'verified_live',matchClassification:'verified_match',lastUpdated:new Date().toISOString()};
describe('Ivory Rose-Gold price integrity',()=>{
  it('rejects stale, future, unverified, mismatched and out-of-stock offers',()=>{
    expect(isVerifiedLiveOffer(offer)).toBe(true);
    for(const change of [{lastUpdated:undefined},{lastUpdated:'2020-01-01T00:00:00Z'},{lastUpdated:'2099-01-01T00:00:00Z'},{verificationStatus:'cached_live' as const},{matchClassification:'possible_match' as const},{inStock:false}]) expect(isVerifiedLiveOffer({...offer,...change})).toBe(false);
  });
  it('ranks selling prices without mixing unknown delivery or seeded coupons',()=>{
    expect(getVerifiedLowestOffer([offer,{...offer,price:550,totalCost:300}])?.price).toBe(499);
  });
  it('rejects search, collection, home and misleading retailer URLs',()=>{
    for(const url of ['https://www.nykaa.com/','https://www.nykaa.com/search?q=spf','https://brand.in/collections/sunscreen','https://www.amazon.in/s?k=spf','https://www.myntra.com/sunscreen']) expect(isDirectProductUrl(url)).toBe(false);
    expect(isDirectProductUrl('https://beminimalist.co/products/multi-vitamin-spf-50')).toBe(true);
  });
  it('offers at least eight sunscreen identities across six brands without invented offers',()=>{
    const rows=searchProductsLocal([...PRODUCTS_DATA,...DISCOVERY_PRODUCTS],'sunscreen');
    expect(rows.length).toBeGreaterThanOrEqual(8);expect(new Set(rows.map(p=>p.brand)).size).toBeGreaterThanOrEqual(6);
    expect(DISCOVERY_PRODUCTS.every(p=>p.price===0&&p.storeOffers.length===0)).toBe(true);
  });
  it('does not refresh the timestamp of an undated search result',()=>{
    const result=convertWorkerSearchProduct({id:'test',title:'Sunscreen SPF 50',brand:'Test',category:'skincare',imageUrl:null,lowestPrice:499,mrp:600,discountPercent:17,availableStores:['Nykaa'],quantity:'50 g',offers:[{retailer:'Nykaa',title:'Test Sunscreen SPF 50 50 g',price:499,mrp:600,inStock:true,url:offer.purchaseUrl,source:'live',verificationStatus:'verified_live',matchClassification:'verified_match'}]});
    expect(result.price).toBe(0);expect(result.storeOffers[0].lastUpdated).toBeUndefined();
  });
});
