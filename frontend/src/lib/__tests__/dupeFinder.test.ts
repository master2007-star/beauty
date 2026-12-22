import { describe, expect, it } from 'vitest';
import { findDupes } from '../dupeFinder';
import type { Product } from '../../types';

const product = (overrides: Partial<Product> & Pick<Product, 'id' | 'brand' | 'price' | 'category' | 'keyIngredients'>) => ({
  name: overrides.id, subcategory: 'Serum', quantity: '30 ml', image: '', description: '',
  brandTier: 'Affordable' as const, howToUse: {} as Product['howToUse'], storeOffers: [],
  ...overrides,
} as Product);

describe('findDupes', () => {
  const original = product({ id: 'o', brand: 'Brand A', price: 1000, category: 'skincare', keyIngredients: ['Niacinamide', 'Hyaluronic Acid'] });

  it('ranks same-category cheaper products by ingredient overlap, then cheaper price', () => {
    const partial = product({ id: 'partial', brand: 'Brand B', price: 200, category: 'skincare', keyIngredients: ['Niacinamide'] });
    const exact = product({ id: 'exact', brand: 'Brand C', price: 500, category: 'skincare', keyIngredients: ['Niacinamide', 'Hyaluronic Acid'] });
    const exactCheaper = product({ id: 'exact-cheaper', brand: 'Brand D', price: 300, category: 'skincare', keyIngredients: ['Niacinamide', 'Hyaluronic Acid'] });
    expect(findDupes(original, [partial, exact, exactCheaper]).map(match => match.product.id)).toEqual(['exact-cheaper', 'exact', 'partial']);
    expect(findDupes(original, [exact])[0].sharedIngredients).toEqual(['niacinamide', 'hyaluronic acid']);
  });

  it('excludes self, same-brand products, wrong categories, and non-cheaper products', () => {
    const candidates = [
      original,
      product({ id: 'brand', brand: 'Brand A', price: 10, category: 'skincare', keyIngredients: ['Niacinamide'] }),
      product({ id: 'category', brand: 'Brand B', price: 10, category: 'makeup', keyIngredients: ['Niacinamide'] }),
      product({ id: 'price', brand: 'Brand B', price: 1000, category: 'skincare', keyIngredients: ['Niacinamide'] }),
    ];
    expect(findDupes(original, candidates)).toEqual([]);
  });

  it('returns an honest empty result when there is no ingredient match', () => {
    const candidate = product({ id: 'none', brand: 'Brand B', price: 100, category: 'skincare', keyIngredients: ['Retinol'] });
    expect(findDupes(original, [candidate])).toEqual([]);
    expect(findDupes({ ...original, keyIngredients: [] }, [candidate])).toEqual([]);
  });

  it('normalizes ingredient punctuation and whitespace, but never matches unknown names by guesswork', () => {
    const normalized = product({ id: 'normalized', brand: 'Brand B', price: 300, category: 'skincare', keyIngredients: ['  hyaluronic   acid! '] });
    const unknown = product({ id: 'unknown', brand: 'Brand C', price: 200, category: 'skincare', keyIngredients: ['Madeupylate'] });
    expect(findDupes(original, [normalized]).map(match => match.sharedIngredients)).toEqual([['hyaluronic acid']]);
    expect(findDupes(original, [unknown])).toEqual([]);
  });

  it('returns no matches for invalid or non-positive source prices', () => {
    const candidate = product({ id: 'candidate', brand: 'Brand B', price: 10, category: 'skincare', keyIngredients: ['Niacinamide'] });
    expect(findDupes({ ...original, price: 0 }, [candidate])).toEqual([]);
    expect(findDupes({ ...original, price: Number.NaN }, [candidate])).toEqual([]);
  });
});
