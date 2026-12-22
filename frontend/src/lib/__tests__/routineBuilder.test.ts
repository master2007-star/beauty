import { describe, expect, it } from 'vitest';
import type { Product } from '../../types';
import { buildRoutine, findRoutineConflicts } from '../routineBuilder';

function product(id: string, subcategory: Product['subcategory'], keyIngredients: string[] = [], price = 100): Product {
  return { id, name: id, brand: 'Test', brandTier: 'Affordable', category: 'skincare', subcategory, quantity: '30 ml', price, image: '', description: '', keyIngredients, howToUse: { routine: 'AM & PM', stepNumber: 1, instructions: '' }, storeOffers: [] };
}
const options = { skinType: 'normal' as const, concerns: [], budget: 1000, phase: 'AM' as const };

describe('routine builder', () => {
  it('orders steps and includes sunscreen only in AM', () => {
    const products = [product('spf', 'Sunscreen'), product('cream', 'Moisturiser'), product('serum', 'Serums'), product('wash', 'Face Wash')];
    expect(buildRoutine(products, options).steps.map((step) => step.product?.id)).toEqual(['wash', 'serum', 'cream', 'spf']);
    expect(buildRoutine(products, { ...options, phase: 'PM' }).steps.map((step) => step.id)).toEqual(['cleanser', 'treatment', 'moisturiser']);
  });
  it('does not exceed the total budget and honestly shows unmatched steps', () => {
    const result = buildRoutine([product('wash', 'Face Wash', [], 300), product('spf', 'Sunscreen', [], 300)], { ...options, budget: 400 });
    expect(result.estimatedTotal).toBeLessThanOrEqual(400);
    expect(result.steps.some((step) => !step.product && step.emptyReason)).toBe(true);
  });
  it('flags only the explicit retinol and acid combination rule', () => {
    expect(findRoutineConflicts([product('r', 'Serums', ['Retinol']), product('a', 'Serums', ['Glycolic Acid'])])).toHaveLength(1);
    expect(findRoutineConflicts([product('r', 'Serums', ['Retinol']), product('n', 'Serums', ['Niacinamide'])])).toEqual([]);
    expect(findRoutineConflicts([product('c', 'Serums', ['Vitamin C']), product('a', 'Serums', ['Salicylic Acid'])])).toHaveLength(1);
  });
  it('PM excludes sunscreen even when catalogue sunscreen exists', () => {
    expect(buildRoutine([product('spf', 'Sunscreen')], { ...options, phase: 'PM' }).steps.some((step) => step.product?.subcategory === 'Sunscreen')).toBe(false);
  });

  it('does not select zero-priced items and returns an explicit empty routine for empty input', () => {
    const result = buildRoutine([product('free-wash', 'Face Wash', [], 0)], options);
    expect(result.estimatedTotal).toBe(0);
    expect(result.steps.every(step => !step.product && step.emptyReason)).toBe(true);
    expect(buildRoutine([], options).steps.every(step => !step.product)).toBe(true);
  });

  it('warns when selected treatment and acid coexist in the same routine', () => {
    const result = buildRoutine([
      product('retinol', 'Serums', ['Retinol'], 100),
      product('acid-cleanser', 'Face Wash', ['Glycolic Acid'], 100),
    ], options);
    expect(result.steps.map(step => step.product?.id)).toContain('retinol');
    expect(result.warnings.join(' ')).toMatch(/retinol and exfoliating acids/i);
  });
});
