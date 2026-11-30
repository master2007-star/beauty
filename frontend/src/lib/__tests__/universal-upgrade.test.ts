import { describe, it, expect } from 'vitest';
import {
  detectQueryIntent,
  extractCanonicalDomain,
  isValidProductUrl,
  registerDiscoveredRetailer,
  getRetailersForCategory,
} from '../retailers';
import { evaluateProductMatch } from '../matching';
import { getRetailerProductUrl } from '../../utils/productLinks';
import {
  clearSearchHistory,
  getSearchHistory,
  recordSearchHistory,
} from '../searchEngine';
import type { Product } from '../../types';

const makeTechProduct = (overrides: Partial<Product> = {}): Product => ({
  id: 'tech-1',
  name: 'Samsung Galaxy S26 Ultra 256GB',
  brand: 'Samsung',
  brandTier: 'Luxury',
  category: 'smartphones',
  subcategory: 'Smartphones',
  quantity: '256GB',
  price: 129999,
  image: '',
  description: 'Flagship smartphone',
  keyIngredients: [],
  howToUse: { routine: 'AM', stepNumber: 1, instructions: 'Standard' },
  storeOffers: [],
  ...overrides,
});

describe('Universal Indian Shopping & Dynamic Retailer Registry', () => {
  it('detects universal categories, brands, and hardware specs', () => {
    const phone = detectQueryIntent('Samsung Galaxy S26 Ultra 256GB');
    expect(phone.category).toBe('smartphones');
    expect(phone.brand).toBe('Samsung');
    expect(phone.specs.storage).toBe('256GB');

    const laptop = detectQueryIntent('Lenovo LOQ RTX 3050');
    expect(laptop.category).toBe('laptops');
    expect(laptop.brand).toBe('Lenovo');
    expect(laptop.specs.gpu).toBe('RTX 3050');

    const shoes = detectQueryIntent('Nike Air Force 1 Shoes');
    expect(shoes.category).toBe('footwear');
    expect(shoes.brand).toBe('Nike');

    const skincare = detectQueryIntent('Cetaphil Gentle Skin Cleanser 250 ml');
    expect(skincare.category).toBe('skincare');
    expect(skincare.brand).toBe('Cetaphil');
  });

  it('dynamically registers valid Indian retailers and rejects non-retailer/homepage URLs', () => {
    expect(extractCanonicalDomain('https://www.croma.com/samsung-s26/p/1')).toBe('croma.com');
    expect(extractCanonicalDomain('https://www.youtube.com/watch?v=abc')).toBeNull();
    expect(isValidProductUrl('https://www.flipkart.com/samsung-galaxy/p/itm123')).toBe(true);
    expect(isValidProductUrl('https://www.flipkart.com/')).toBe(false);

    const added = registerDiscoveredRetailer(
      'https://www.vijaysales.com/p/223344',
      'Vijay Sales',
      'smartphones'
    );
    expect(added?.domain).toBe('vijaysales.com');

    const custom = registerDiscoveredRetailer(
      'https://shop.customindianstore.in/product/xyz',
      undefined,
      'electronics'
    );
    expect(custom?.domain).toBe('shop.customindianstore.in');
    expect(getRetailersForCategory('pc-components').some((r) => r.domain === 'mdcomputers.in')).toBe(true);
  });

  it('prevents hardware configuration mismatches in electronics', () => {
    const s26Ultra = makeTechProduct();
    expect(
      evaluateProductMatch(s26Ultra, {
        brand: 'Samsung',
        name: 'Samsung Galaxy S26 Ultra 512GB',
        quantity: '512GB',
      }).compatible
    ).toBe(false);

    expect(
      evaluateProductMatch(s26Ultra, {
        brand: 'Samsung',
        name: 'Samsung Galaxy S26 256GB',
        quantity: '256GB',
      }).compatible
    ).toBe(false);

    const laptop = makeTechProduct({
      id: 'lap-1',
      brand: 'Lenovo',
      name: 'Lenovo LOQ RTX 3050',
      category: 'laptops',
      subcategory: 'Laptops',
      quantity: '16GB',
    });
    expect(
      evaluateProductMatch(laptop, {
        brand: 'Lenovo',
        name: 'Lenovo LOQ RTX 4060',
        quantity: '16GB',
      }).compatible
    ).toBe(false);
    expect(
      evaluateProductMatch(laptop, {
        brand: 'Lenovo',
        name: 'Lenovo LOQ RTX 3050',
        quantity: '16GB',
        url: 'https://www.flipkart.com/lenovo-loq-rtx-3050/p/itm999',
      }).compatible
    ).toBe(true);
  });

  it('resolves direct URLs for dynamic retailers and falls back safely for invalid URLs', () => {
    const direct = getRetailerProductUrl(
      { brand: 'Lenovo', name: 'LOQ RTX 3050' },
      'Croma',
      'https://www.croma.com/lenovo-loq-rtx-3050/p/305001'
    );
    expect(direct).toBe('https://www.croma.com/lenovo-loq-rtx-3050/p/305001');

    const fallback = getRetailerProductUrl(
      { brand: 'Lenovo', name: 'LOQ RTX 3050' },
      'Croma',
      'https://www.croma.com/'
    );
    expect(fallback).toContain('croma.com/search');
  });

  it('persists and clears search history cleanly', () => {
    clearSearchHistory();
    recordSearchHistory('Samsung Galaxy S26 Ultra');
    recordSearchHistory('Lenovo LOQ RTX 3050');
    expect(getSearchHistory()).toEqual(['Lenovo LOQ RTX 3050', 'Samsung Galaxy S26 Ultra']);
    clearSearchHistory();
    expect(getSearchHistory()).toEqual([]);
  });
});
