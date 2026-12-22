import { describe, expect, it } from 'vitest';
import { checkIngredientList, explainIngredient, findProductsContaining, parseIngredientList } from '../ingredientChecker';
import type { Product } from '../../types';

describe('ingredient checker', () => {
  it('explains a known ingredient', () => {
    expect(explainIngredient('Glycerin')).toMatchObject({ known: true, canonicalName: 'Glycerin' });
  });
  it('keeps unknown ingredients explicitly unknown without invented claims', () => {
    expect(explainIngredient('Madeupylate')).toMatchObject({ known: false, benefit: 'No benefit claim is available.' });
  });
  it('flags fragrance cautions', () => {
    expect(explainIngredient('Parfum').cautions.join(' ')).toMatch(/sensitivity|irritation/i);
  });
  it('resolves common synonyms', () => {
    expect(explainIngredient('aqua').canonicalName).toBe('Water');
  });
  it('parses comma/newline input, trims and deduplicates case-insensitively', () => {
    expect(parseIngredientList(' Water, glycerin\nWATER ; Niacinamide ')).toEqual(['Water', 'glycerin', 'Niacinamide']);
  });
  it('returns an empty result for empty input', () => {
    expect(checkIngredientList(' \n, ')).toEqual([]);
  });
  it('matches catalogue key ingredients using known aliases', () => {
    const product = { keyIngredients: ['Hyaluronic Acid'] } as Product;
    expect(findProductsContaining('Sodium Hyaluronate', [product])).toEqual([product]);
  });

  it('does not match unrelated unknown ingredient names and handles empty queries', () => {
    const product = { keyIngredients: ['Madeupylate'] } as Product;
    expect(findProductsContaining('Othermadeupylate', [product])).toEqual([]);
    expect(findProductsContaining('', [product])).toEqual([]);
    expect(parseIngredientList(' , ; \n')).toEqual([]);
  });

  it('keeps unknown ingredient claims explicitly limited in list summaries', () => {
    const [unknown] = checkIngredientList('Madeupylate');
    expect(unknown.known).toBe(false);
    expect(unknown.notes).toContain('no safety or comedogenicity claim');
  });
});
