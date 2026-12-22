import type { Product } from '../types';

export interface DupeMatch {
  product: Product;
  sharedIngredients: string[];
  similarity: number;
  savings: number;
}

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function findDupes(original: Product, catalogue: Product[]): DupeMatch[] {
  const ingredients = new Set(original.keyIngredients.map(normalize).filter(Boolean));
  if (!ingredients.size || !Number.isFinite(original.price) || original.price <= 0) return [];

  return catalogue
    .filter(candidate => candidate.id !== original.id
      && candidate.brand.toLowerCase() !== original.brand.toLowerCase()
      && candidate.category === original.category
      && Number.isFinite(candidate.price) && candidate.price > 0 && candidate.price < original.price)
    .map(product => {
      const sharedIngredients = [...new Set(product.keyIngredients.map(normalize))]
        .filter(ingredient => ingredients.has(ingredient));
      const similarity = sharedIngredients.length / Math.max(ingredients.size, new Set(product.keyIngredients.map(normalize)).size);
      return { product, sharedIngredients, similarity, savings: original.price - product.price };
    })
    .filter(match => match.sharedIngredients.length > 0)
    .sort((a, b) => b.similarity - a.similarity || a.product.price - b.product.price || a.product.name.localeCompare(b.product.name));
}
