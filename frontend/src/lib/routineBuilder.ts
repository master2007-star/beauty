import type { Product } from '../types';

export type RoutinePhase = 'AM' | 'PM';
export type RoutineSkinType = 'oily' | 'dry' | 'combination' | 'normal' | 'sensitive';
export type RoutineConcern = 'acne' | 'dryness' | 'uneven tone' | 'texture';
export interface RoutineOptions { skinType: RoutineSkinType; concerns: RoutineConcern[]; budget: number; phase: RoutinePhase }
export interface RoutineStep {
  id: string; label: string; product?: Product; reason?: string; emptyReason?: string;
  matches: (product: Product) => boolean;
}
export interface BuiltRoutine { steps: RoutineStep[]; warnings: string[]; estimatedTotal: number }

const rules = [
  { key: 'retinol', pattern: /\b(retinol|retinoid)\b/i },
  { key: 'exfoliating acid', pattern: /\b(aha|bha|glycolic acid|lactic acid|salicylic acid)\b/i },
  { key: 'vitamin c', pattern: /\b(vitamin c|ascorbic acid|l-ascorbic)\b/i },
];

export function findRoutineConflicts(products: Product[]): string[] {
  const keys = new Set(products.flatMap((p) => rules.filter((rule) => rule.pattern.test(p.keyIngredients.join(' '))).map((rule) => rule.key)));
  const warnings: string[] = [];
  if (keys.has('retinol') && keys.has('exfoliating acid')) warnings.push('Retinol and exfoliating acids (AHA/BHA) appear together. This local rule flags a potentially irritating combination; consider alternating use rather than layering.');
  if (keys.has('vitamin c') && keys.has('exfoliating acid')) warnings.push('Vitamin C and exfoliating acids appear together. This local rule flags a potentially irritating combination; consider separating their use.');
  return warnings;
}

export function buildRoutine(products: Product[], options: RoutineOptions): BuiltRoutine {
  const skincare = products.filter((p) => p.category === 'skincare');
  const sequence = [
    { id: 'cleanser', label: 'cleanser', match: (p: Product) => p.subcategory === 'Face Wash' || p.subcategory === 'Makeup Remover' },
    { id: 'treatment', label: 'treatment / serum', match: (p: Product) => p.subcategory === 'Serums' || p.subcategory === 'Toners' },
    { id: 'moisturiser', label: 'moisturiser', match: (p: Product) => p.subcategory === 'Moisturiser' },
    ...(options.phase === 'AM' ? [{ id: 'sunscreen', label: 'sunscreen', match: (p: Product) => p.subcategory === 'Sunscreen' }] : []),
  ];
  let remaining = Math.max(0, options.budget);
  const used = new Set<string>();
  const steps = sequence.map(({ id, label, match }) => {
    const candidates = skincare.filter((p) => match(p) && !used.has(p.id) && p.price > 0 && p.price <= remaining);
    candidates.sort((a, b) => suitability(b, options) - suitability(a, options) || a.price - b.price);
    const product = candidates[0];
    if (product) { used.add(product.id); remaining -= product.price; }
    const reason = product ? `Matched from listed catalogue category${product.keyIngredients.length ? ` and key ingredients (${product.keyIngredients.slice(0, 3).join(', ')})` : ''}; suitability is a broad catalogue match, not a guarantee.` : undefined;
    return { id, label, product, reason, emptyReason: product ? undefined : `No catalogue product for this ${label} step fits the remaining ₹${remaining.toLocaleString('en-IN')} budget. Increase your budget or remove another step.`, matches: match };
  });
  const chosen = steps.flatMap((step) => step.product ? [step.product] : []);
  return { steps, warnings: findRoutineConflicts(chosen), estimatedTotal: chosen.reduce((sum, p) => sum + p.price, 0) };
}

function suitability(product: Product, options: RoutineOptions): number {
  const skinText = (product.skinType ?? '').toLowerCase();
  let score = skinText.includes(options.skinType) || skinText.includes('all skin') ? 2 : 0;
  const ingredientText = product.keyIngredients.join(' ').toLowerCase();
  for (const concern of options.concerns) {
    if (concern === 'acne' && /salicylic|niacinamide/.test(ingredientText)) score += 2;
    if (concern === 'dryness' && /hyaluronic|glycerin|ceramide|squalane/.test(ingredientText)) score += 2;
    if (concern === 'uneven tone' && /vitamin c|niacinamide|glycolic/.test(ingredientText)) score += 2;
    if (concern === 'texture' && /retinol|glycolic|lactic|salicylic/.test(ingredientText)) score += 2;
  }
  return score;
}
