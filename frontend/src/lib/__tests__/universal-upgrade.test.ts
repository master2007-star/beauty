import { describe, it, expect } from 'vitest';
import {
  detectQueryIntent,
  extractCanonicalDomain,
  getRetailersForCategory,
  isNonBeautyQuery,
  isValidProductUrl,
  registerDiscoveredRetailer,
  UNSUPPORTED_BEAUTY_MESSAGE,
} from '../retailers';
import { evaluateProductMatch } from '../matching';
import { getRetailerProductUrl, isProductSearchUrl } from '../../utils/productLinks';
import {
  clearSearchHistory,
  getSearchHistory,
  recordSearchHistory,
} from '../searchEngine';
import { decodeHtmlEntities } from '../validation';
import type { Product } from '../../types';

const makeBeautyProduct = (overrides: Partial<Product> = {}): Product => ({
  id: 'beauty-1',
  name: 'Watermelon Cooling Sunscreen SPF 50+ 50g',
  brand: 'Dot & Key',
  brandTier: 'Affordable',
  category: 'skincare',
  subcategory: 'Sunscreen',
  quantity: '50 g',
  price: 445,
  image: '',
  description: 'Cooling sunscreen',
  keyIngredients: ['Niacinamide', 'Hyaluronic Acid'],
  howToUse: { routine: 'AM', stepNumber: 4, instructions: 'Apply generously' },
  storeOffers: [],
  ...overrides,
});

describe('Beauty-Only Indian Shopping & Retailer Registry', () => {
  it('detects beauty categories, brands, and package sizes', () => {
    const sunscreen = detectQueryIntent('Dot & Key Watermelon Sunscreen 50 g');
    expect(sunscreen.category).toBe('skincare');
    expect(sunscreen.subcategory).toBe('Sunscreen');
    expect(sunscreen.brand).toBe('Dot & Key');
    expect(sunscreen.specs.size).toBe('50 g');

    const makeup = detectQueryIntent('Maybelline Sky High Mascara');
    expect(makeup.category).toBe('makeup');
    expect(makeup.subcategory).toBe('Mascara');

    const hair = detectQueryIntent('Minimalist Hair Growth Serum');
    expect(hair.category).toBe('haircare');

    const cleanser = detectQueryIntent('Cetaphil Gentle Skin Cleanser 250 ml');
    expect(cleanser.category).toBe('skincare');
    expect(cleanser.brand).toBe('Cetaphil');
  });

  it('rejects non-beauty queries such as smartphones, laptops, and appliances', () => {
    expect(isNonBeautyQuery('iPhone 17 Pro Max')).toBe(true);
    expect(isNonBeautyQuery('Samsung Galaxy S26 Ultra')).toBe(true);
    expect(isNonBeautyQuery('Lenovo LOQ RTX 3050')).toBe(true);
    expect(isNonBeautyQuery('LG Double Door Refrigerator')).toBe(true);
    expect(isNonBeautyQuery('Dot & Key Sunscreen')).toBe(false);
    expect(isNonBeautyQuery('Cetaphil Gentle Skin Cleanser')).toBe(false);
    expect(UNSUPPORTED_BEAUTY_MESSAGE).toBe(
      'Only beauty, skincare, haircare, and makeup products are supported'
    );
  });

  it('registers Indian beauty retailers and rejects non-retailer/homepage URLs', () => {
    expect(extractCanonicalDomain('https://www.nykaa.com/dot-key/p/123')).toBe('nykaa.com');
    expect(extractCanonicalDomain('https://blinkit.com/prn/dot-key/prid/507411')).toBe('blinkit.com');
    expect(extractCanonicalDomain('https://www.youtube.com/watch?v=abc')).toBeNull();
    expect(isValidProductUrl('https://www.purplle.com/product/dot-and-key-sunscreen')).toBe(true);
    expect(isValidProductUrl('https://www.nykaa.com/')).toBe(false);

    const added = registerDiscoveredRetailer(
      'https://www.dotandkey.com/products/watermelon-cooling-spf-50-face-sunscreen',
      'Dot & Key',
      'skincare'
    );
    expect(added?.domain).toBe('dotandkey.com');

    const skincareStores = getRetailersForCategory('skincare').map((r) => r.name);
    expect(skincareStores).toContain('Nykaa');
    expect(skincareStores).toContain('Tira Beauty');
    expect(skincareStores).toContain('Purplle');
    expect(skincareStores).toContain('Blinkit');
  });

  it('prevents cross-brand and concentration mismatches in beauty matching', () => {
    const sunscreen = makeBeautyProduct();
    expect(
      evaluateProductMatch(sunscreen, {
        brand: 'Hyphen',
        name: 'All I Need Sunscreen SPF 50',
        quantity: '50 g',
      }).compatible
    ).toBe(false);

    expect(
      evaluateProductMatch(sunscreen, {
        brand: 'Dot & Key',
        name: 'Watermelon Cooling Sunscreen',
        url: 'https://www.amazon.in/dp/B09XYZ1234',
        isLiveGrounded: true,
      }).compatible
    ).toBe(true);

    expect(
      evaluateProductMatch(sunscreen, {
        brand: 'Dot & Key',
        name: 'Watermelon Cooling Sunscreen SPF 50 Duo Combo',
        url: 'https://www.purplle.com/product/dot-and-key-duo',
        isLiveGrounded: true,
      }).compatible
    ).toBe(false);

    expect(isProductSearchUrl('https://www.nykaa.com/dot-key/p/14072071')).toBe(false);
    expect(isProductSearchUrl('https://www.amazon.in/dp/B09XYZ1234')).toBe(false);
    expect(isProductSearchUrl('https://www.purplle.com/product/dot-key-sunscreen')).toBe(false);
    expect(isProductSearchUrl('https://www.myntra.com/sunscreen/dot-key/123/buy')).toBe(false);
    expect(isProductSearchUrl('https://www.dotandkey.com/products/watermelon-sunscreen')).toBe(false);
    expect(isProductSearchUrl('https://www.amazon.in/s?k=Dot+%26+Key')).toBe(true);
    expect(isProductSearchUrl('https://www.purplle.com/search?q=Dot+%26+Key')).toBe(true);
  });

  it('resolves direct beauty store URLs and falls back safely for invalid URLs', () => {
    const direct = getRetailerProductUrl(
      { brand: 'Dot & Key', name: 'Watermelon Cooling Sunscreen' },
      'Purplle',
      'https://www.purplle.com/product/dot-and-key-watermelon-sunscreen'
    );
    expect(direct).toBe('https://www.purplle.com/product/dot-and-key-watermelon-sunscreen');

    const fallback = getRetailerProductUrl(
      { brand: 'Dot & Key', name: 'Watermelon Cooling Sunscreen' },
      'Nykaa',
      'https://www.nykaa.com/'
    );
    expect(fallback).toContain('nykaa.com/search/result/');
  });

  it('persists and clears beauty search history cleanly', () => {
    clearSearchHistory();
    recordSearchHistory('Dot & Key Sunscreen');
    recordSearchHistory('Minimalist Niacinamide');
    expect(getSearchHistory()).toEqual(['Minimalist Niacinamide', 'Dot & Key Sunscreen']);
    clearSearchHistory();
    expect(getSearchHistory()).toEqual([]);
  });

  it('decodes HTML entities in product titles and brands', () => {
    expect(decodeHtmlEntities('Dot &amp; Key Watermelon&#39;s &quot;SPF 50&quot;')).toBe(
      'Dot & Key Watermelon\'s "SPF 50"'
    );
  });
});
