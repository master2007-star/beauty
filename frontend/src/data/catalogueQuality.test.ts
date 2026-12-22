import { describe, expect, it } from 'vitest';
import { PRODUCTS_DATA } from './products';

describe('catalogue data quality', () => {
  it('has unique product ids and normalized names', () => {
    const ids = PRODUCTS_DATA.map(({ id }) => id);
    const names = PRODUCTS_DATA.map(({ name }) => name.trim().toLocaleLowerCase());

    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(names).size).toBe(names.length);
  });

  it('has required identity, category, image, and positive price fields', () => {
    for (const product of PRODUCTS_DATA) {
      expect(product.id.trim(), `${product.name}: id`).not.toBe('');
      expect(product.name.trim(), `${product.id}: name`).not.toBe('');
      expect(product.brand.trim(), `${product.id}: brand`).not.toBe('');
      expect(product.category.trim(), `${product.id}: category`).not.toBe('');
      expect(product.subcategory.trim(), `${product.id}: subcategory`).not.toBe('');
      expect(product.image.trim(), `${product.id}: image`).not.toBe('');
      expect(product.image, `${product.id}: placeholder image`).not.toMatch(/placeholder|unsplash|via\.placeholder/i);
      expect(Number.isFinite(product.price) && product.price > 0, `${product.id}: price`).toBe(true);
      if (product.originalPrice !== undefined) {
        expect(
          Number.isFinite(product.originalPrice) && product.originalPrice >= product.price,
          `${product.id}: MRP must be at least selling price`,
        ).toBe(true);
      }
    }
  });

  it('has local catalogue image assets and reports sunscreen brand diversity', () => {
    const sunscreenBrands = new Set(
      PRODUCTS_DATA
        .filter(({ subcategory }) => subcategory.toLocaleLowerCase() === 'sunscreen')
        .map(({ brand }) => brand.trim().toLocaleLowerCase()),
    );

    expect(sunscreenBrands.size).toBeGreaterThanOrEqual(8);
    expect(PRODUCTS_DATA.filter(({ subcategory }) => subcategory.toLocaleLowerCase() === 'sunscreen').length)
      .toBeGreaterThanOrEqual(8);
    for (const product of PRODUCTS_DATA) {
      expect(product.image, `${product.id}: image URL`).toMatch(/^\/images\/products\/[^/]+\.webp$/);
    }
    console.info(`Catalogue audit: ${PRODUCTS_DATA.length} products; ${sunscreenBrands.size} sunscreen brands.`);
  });
});
