import type { Product } from '../types';

export interface IngredientProfile {
  canonicalName: string;
  does: string;
  benefit: string;
  cautions: string[];
  notes: string;
}

export interface IngredientResult extends IngredientProfile {
  inputName: string;
  known: boolean;
}

const profiles: IngredientProfile[] = [
  { canonicalName: 'Water', does: 'Acts as the base that dissolves or carries other ingredients.', benefit: 'Helps make a product spread and apply evenly.', cautions: [], notes: 'Also commonly listed as Aqua.' },
  { canonicalName: 'Glycerin', does: 'A humectant that attracts water to the outer skin layer.', benefit: 'Can help skin feel hydrated and comfortable.', cautions: [], notes: 'Usually suitable for many skin types; individual reactions vary.' },
  { canonicalName: 'Hyaluronic Acid', does: 'A water-binding humectant used in moisturising formulas.', benefit: 'Helps skin feel hydrated and plumper.', cautions: [], notes: 'May appear as Sodium Hyaluronate.' },
  { canonicalName: 'Sodium Hyaluronate', does: 'A form of hyaluronic acid used to bind water.', benefit: 'Helps skin feel hydrated.', cautions: [], notes: 'Related to hyaluronic acid; not a guarantee of a particular result.' },
  { canonicalName: 'Niacinamide', does: 'A form of vitamin B3 used to support the skin barrier and even-looking tone.', benefit: 'May support a more even-looking complexion and comfortable skin.', cautions: ['Some people experience temporary flushing or irritation, especially with stronger formulas.'], notes: 'Also called nicotinamide.' },
  { canonicalName: 'Retinol', does: 'A vitamin A derivative used as a skin-renewing active.', benefit: 'Can improve the appearance of uneven texture over time.', cautions: ['Strong active: may cause dryness, peeling, or irritation. Introduce cautiously; daytime sun protection is important.'], notes: 'Avoid medical interpretation; suitability varies.' },
  { canonicalName: 'Salicylic Acid', does: 'A beta-hydroxy acid used to exfoliate within oil-prone areas.', benefit: 'Can help improve the look of clogged pores.', cautions: ['Active exfoliant: may cause dryness or irritation, particularly alongside other strong actives.'], notes: 'Also known as BHA.' },
  { canonicalName: 'Glycolic Acid', does: 'An alpha-hydroxy acid that exfoliates the skin surface.', benefit: 'Can help skin look smoother and more even.', cautions: ['Strong exfoliating active: may irritate or increase sun sensitivity.'], notes: 'Frequency and formula strength matter.' },
  { canonicalName: 'Lactic Acid', does: 'An alpha-hydroxy acid used for surface exfoliation and hydration.', benefit: 'Can help improve the look of rough texture.', cautions: ['May irritate sensitive skin or increase sun sensitivity.'], notes: 'Formula strength affects how it feels.' },
  { canonicalName: 'Fragrance', does: 'Adds scent to a product.', benefit: 'Provides a scented product experience.', cautions: ['Fragrance can trigger sensitivity or irritation in some people.'], notes: 'May be listed as Parfum or Aroma.' },
  { canonicalName: 'Alcohol Denat.', does: 'A volatile solvent used to help formulas dry quickly or feel lightweight.', benefit: 'Can reduce a heavy or greasy feel.', cautions: ['May feel drying or irritating for some people, especially in leave-on products.'], notes: 'Not the same as fatty alcohols such as cetyl alcohol.' },
  { canonicalName: 'Cetyl Alcohol', does: 'A fatty alcohol used to soften and thicken formulas.', benefit: 'Helps provide a creamy, conditioning feel.', cautions: [], notes: 'Different from drying alcohols; reactions are still individual.' },
  { canonicalName: 'Coconut Oil', does: 'An emollient oil that softens skin.', benefit: 'Helps reduce a dry, tight feel.', cautions: [], notes: 'May feel heavy or clog-prone for some acne-prone users; comedogenicity is individual and formula-dependent.' },
  { canonicalName: 'Dimethicone', does: 'A silicone that forms a smooth, protective-feeling layer.', benefit: 'Helps reduce moisture loss and improve slip.', cautions: [], notes: 'Generally considered low clogging-risk, but personal response varies.' },
  { canonicalName: 'Tocopherol', does: 'A form of vitamin E used as an antioxidant and skin-conditioning ingredient.', benefit: 'Helps condition skin and protect the formula from oxidation.', cautions: [], notes: 'Also called Vitamin E.' },
];

const aliases: Record<string, string> = {
  aqua: 'Water',
  parfum: 'Fragrance',
  aroma: 'Fragrance',
  nicotinamide: 'Niacinamide',
  'sodium hyaluronate': 'Hyaluronic Acid',
  bha: 'Salicylic Acid',
  'vitamin e': 'Tocopherol',
};
const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
const profileByName = new Map(profiles.map((profile) => [normalize(profile.canonicalName), profile]));

export function parseIngredientList(value: string): string[] {
  const seen = new Set<string>();
  return value.split(/[,\n\r;]+/).map((name) => name.trim()).filter((name) => {
    const key = normalize(name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function explainIngredient(name: string): IngredientResult {
  const inputName = name.trim();
  const key = normalize(inputName);
  const canonicalName = aliases[key] ?? inputName;
  const profile = profileByName.get(normalize(canonicalName));
  if (profile) return { ...profile, inputName, known: true };
  return {
    inputName, canonicalName: inputName, known: false,
    does: 'No verified explanation is available in this checker.',
    benefit: 'No benefit claim is available.',
    cautions: [], notes: 'This ingredient is unknown to the local knowledge base; no safety or comedogenicity claim is inferred.',
  };
}

export function checkIngredientList(value: string): IngredientResult[] {
  return parseIngredientList(value).map(explainIngredient);
}

export function findProductsContaining(ingredient: string, products: Product[]): Product[] {
  const searched = explainIngredient(ingredient);
  const target = normalize(searched.canonicalName);
  return products.filter((product) => product.keyIngredients.some((name) => {
    const candidate = explainIngredient(name);
    return normalize(candidate.canonicalName) === target;
  }));
}

export function summarizeIngredients(results: IngredientResult[]): string {
  if (!results.length) return 'Add an ingredient list to see an overview.';
  const cautioned = results.filter((item) => item.cautions.length > 0);
  const unknown = results.filter((item) => !item.known);
  return `${results.length} ingredient${results.length === 1 ? '' : 's'} checked. ${cautioned.length ? `${cautioned.length} have general caution notes.` : 'No listed caution flags in this local guide.'} ${unknown.length ? `${unknown.length} ${unknown.length === 1 ? 'is' : 'are'} not in the knowledge base.` : 'All are covered by the local guide.'}`;
}
