import { ALTERNATIVES_DATA } from '../data/alternatives';
import { CATEGORIES_DATA } from '../data/categories';
import type { LocalPriceObservation, Product } from '../types';
import { checkCompareCompatibility, searchProductsLocal } from './matching';
import {
  computePricePerUnit,
  computeVerifiedDiscount,
  extractGtinFromProduct,
  formatINR,
  isOfferSearchFallback,
  sanitizePrice,
} from './validation';

export interface AssistantMessageContext {
  products: Product[];
  focusedProduct?: Product;
  secondProduct?: Product;
  observations?: LocalPriceObservation[];
}

export interface AssistantResponse {
  mode: 'local_rule_based';
  disclosure: string;
  intent:
    | 'ingredients'
    | 'compare'
    | 'price_diff'
    | 'missing_info'
    | 'category_guidance'
    | 'recommend'
    | 'overview';
  answerMarkdown: string;
  referencedProductIds: string[];
  missingFields: string[];
}

export interface BeautyAssistantProvider {
  readonly id: string;
  readonly isConnectedModel: boolean;
  readonly disclosure: string;
  respond(query: string, context: AssistantMessageContext): Promise<AssistantResponse>;
}

export const LOCAL_ASSISTANT_DISCLOSURE =
  'Local rule-based assistant running offline over stored catalogue metadata. Not connected to an external LLM.';

export function inspectMissingProductFields(
  product: Product,
  observations?: LocalPriceObservation[]
): string[] {
  const missing: string[] = [];

  if (!extractGtinFromProduct(product)) {
    missing.push('Barcode / GTIN unavailable');
  }
  if (sanitizePrice(product.originalPrice) === null) {
    missing.push('MRP unavailable (cannot compute verified discount)');
  }
  if (!product.howToUse?.keyActives || product.howToUse.keyActives.length === 0) {
    missing.push('Detailed active ingredient breakdown unavailable');
  } else if (product.howToUse.keyActives.every((a) => !a.concentration)) {
    missing.push('Exact active ingredient percentages not disclosed in catalogue metadata');
  }
  if (!product.skinType && !product.finish) {
    missing.push('Skin type / finish metadata unspecified');
  }
  if (!product.priceHistory?.length && (!observations || observations.length === 0)) {
    missing.push('Historical price observations unavailable');
  }
  const hasAllSearchOnly =
    product.storeOffers.length > 0 && product.storeOffers.every((o) => isOfferSearchFallback(o));
  if (hasAllSearchOnly) {
    missing.push('Retailer links are search-query fallbacks rather than direct SKU pages');
  }

  return missing;
}

export class RuleBasedBeautyAssistant implements BeautyAssistantProvider {
  readonly id = 'pricewise-local-rules-v1';
  readonly isConnectedModel = false;
  readonly disclosure = LOCAL_ASSISTANT_DISCLOSURE;

  async respond(query: string, context: AssistantMessageContext): Promise<AssistantResponse> {
    const q = query.toLowerCase().trim();
    const { products, focusedProduct, secondProduct, observations } = context;

    // 1. Identify missing product info
    if (
      focusedProduct &&
      /missing|gap|unknown|verify|verified|incomplete|audit|unavailable/.test(q)
    ) {
      const missingFields = inspectMissingProductFields(focusedProduct, observations);
      const lines =
        missingFields.length > 0
          ? missingFields.map((m) => `• ${m}`).join('\n')
          : '• Core price, MRP, ingredients, and size metadata are populated in the local catalogue.';
      return {
        mode: 'local_rule_based',
        disclosure: this.disclosure,
        intent: 'missing_info',
        answerMarkdown: `Metadata check for **${focusedProduct.brand} ${focusedProduct.name}**:\n${lines}`,
        referencedProductIds: [focusedProduct.id],
        missingFields,
      };
    }

    // 2. Compare two products
    if (
      (focusedProduct && secondProduct) ||
      /\bvs\b|\bcompare\b|\bdifference between\b/.test(q)
    ) {
      let a = focusedProduct;
      let b = secondProduct;

      if (!a || !b) {
        const vsParts = q.split(/\bvs\b|\band\b/i).map((s) => s.trim());
        if (vsParts.length >= 2) {
          a = a ?? searchProductsLocal(products, vsParts[0])[0];
          b = b ?? searchProductsLocal(products, vsParts[1]).find((p) => p.id !== a?.id);
        }
      }

      if (a && b) {
        const unitA = computePricePerUnit(a.price, a.quantity);
        const unitB = computePricePerUnit(b.price, b.quantity);
        const compat = checkCompareCompatibility(a, b);
        const shared = a.keyIngredients.filter((ing) =>
          b!.keyIngredients.some((other) => other.toLowerCase() === ing.toLowerCase())
        );

        const parts = [
          `**${a.brand} ${a.name}** (${a.quantity}, ${formatINR(a.price)}${unitA ? ` · ${unitA.formatted}` : ''}) vs **${b.brand} ${b.name}** (${b.quantity}, ${formatINR(b.price)}${unitB ? ` · ${unitB.formatted}` : ''}).`,
          shared.length > 0
            ? `Shared catalogued ingredients: ${shared.join(', ')}.`
            : 'No exact ingredient string overlap recorded in local metadata.',
        ];
        if (compat.warnings.length > 0) {
          parts.push(`Compatibility notes: ${compat.warnings.join(' ')}`);
        }

        return {
          mode: 'local_rule_based',
          disclosure: this.disclosure,
          intent: 'compare',
          answerMarkdown: parts.join('\n\n'),
          referencedProductIds: [a.id, b.id],
          missingFields: [],
        };
      }
    }

    // 3. Explain product ingredients using available product metadata
    if (focusedProduct && /ingredient|active|formulation|suitable|skin type|use|how to/.test(q)) {
      const actives = focusedProduct.howToUse?.keyActives ?? [];
      const activeDetails =
        actives.length > 0
          ? actives
              .map(
                (act) =>
                  `• **${act.name}**${act.concentration ? ` (${act.concentration})` : ' (concentration not listed)'}: ${act.benefit}`
              )
              .join('\n')
          : `Listed key ingredients: ${focusedProduct.keyIngredients.join(', ')}. Detailed per-active breakdown is unavailable in local metadata.`;

      const skinNote = focusedProduct.skinType
        ? `Catalogued suitability: **${focusedProduct.skinType}**.`
        : 'Skin-type suitability is not specified in local metadata.';

      return {
        mode: 'local_rule_based',
        disclosure: this.disclosure,
        intent: 'ingredients',
        answerMarkdown: `From local metadata for **${focusedProduct.brand} ${focusedProduct.name}**:\n\n${activeDetails}\n\n${skinNote}`,
        referencedProductIds: [focusedProduct.id],
        missingFields: inspectMissingProductFields(focusedProduct, observations),
      };
    }

    // 4. Explain price differences / offers / dupes
    if (focusedProduct && /price|cheap|expensive|deal|discount|offer|store|cost|dupe/.test(q)) {
      const validOffers = [...focusedProduct.storeOffers]
        .filter((o) => sanitizePrice(o.price) !== null && o.inStock)
        .sort((x, y) => x.price - y.price);
      const lowest = validOffers[0];
      const highest = validOffers[validOffers.length - 1];
      const unitCost = computePricePerUnit(focusedProduct.price, focusedProduct.quantity);
      const discount = computeVerifiedDiscount(focusedProduct.price, focusedProduct.originalPrice);
      const dupe = ALTERNATIVES_DATA.find(
        (d) => d.originalProductId === focusedProduct.id || d.alternativeProductId === focusedProduct.id
      );

      const lines: string[] = [];
      if (lowest && highest && lowest.storeId !== highest.storeId) {
        lines.push(
          `Across local catalogued offers, **${lowest.storeName}** lists the lowest in-stock price at **${formatINR(lowest.price)}** vs **${highest.storeName}** at **${formatINR(highest.price)}** (a spread of **${formatINR(highest.price - lowest.price)}**).`
        );
      } else if (lowest) {
        lines.push(`Lowest catalogued in-stock price is **${formatINR(lowest.price)}** at **${lowest.storeName}**.`);
      } else {
        lines.push('No in-stock INR price is currently recorded locally.');
      }

      if (discount) {
        lines.push(`Savings vs listed MRP (${formatINR(focusedProduct.originalPrice)}): **${formatINR(discount.amount)} (${discount.percent}% off)**.`);
      } else {
        lines.push('Verified MRP discount cannot be computed (MRP missing or not above current price).');
      }
      if (unitCost) {
        lines.push(`Unit cost: **${unitCost.formatted}** (${focusedProduct.quantity}).`);
      }
      if (dupe) {
        lines.push(
          `Related dupe comparison: **${dupe.alternativeProduct.brand} ${dupe.alternativeProduct.name}** at **${formatINR(dupe.alternativeProduct.price)}** (${dupe.similarityScore}% catalogued ingredient match).`
        );
      }

      return {
        mode: 'local_rule_based',
        disclosure: this.disclosure,
        intent: 'price_diff',
        answerMarkdown: lines.join('\n\n'),
        referencedProductIds: [focusedProduct.id],
        missingFields: [],
      };
    }

    // 5. Category guidance
    if (/category|sunscreen|cleanser|moistur|serum|toner|lip|foundation|blush|mascara|hair|body/.test(q)) {
      const matchedCat = CATEGORIES_DATA.find((c) =>
        q.includes(c.name.toLowerCase()) || q.includes(c.category.toLowerCase())
      );
      const budgetMatch = q.match(/under\s*₹?\s*(\d{2,5})/i);
      const maxBudget = budgetMatch ? Number(budgetMatch[1]) : null;

      let pool = searchProductsLocal(products, q);
      if (maxBudget !== null) {
        pool = pool.filter((p) => {
          const price = sanitizePrice(p.price);
          return price !== null && price <= maxBudget;
        });
      }
      const top = pool.slice(0, 3);

      const header = matchedCat
        ? `**${matchedCat.name}** (${matchedCat.category}): ${matchedCat.description}`
        : 'Local category & ingredient matches:';
      const list =
        top.length > 0
          ? top
              .map(
                (p) =>
                  `• **${p.brand} ${p.name}** — ${formatINR(p.price)} (${p.quantity})${p.skinType ? ` · ${p.skinType}` : ''}`
              )
              .join('\n')
          : 'No local catalogue products matched all requested criteria.';

      return {
        mode: 'local_rule_based',
        disclosure: this.disclosure,
        intent: 'category_guidance',
        answerMarkdown: `${header}\n\n${list}`,
        referencedProductIds: top.map((p) => p.id),
        missingFields: [],
      };
    }

    // 6. General local recommendation / overview
    const budgetMatch = q.match(/under\s*₹?\s*(\d{2,5})/i);
    const maxBudget = budgetMatch ? Number(budgetMatch[1]) : null;
    let candidates = q.length > 2 ? searchProductsLocal(products, q) : products;
    if (candidates.length === 0) candidates = products;
    if (maxBudget !== null) {
      candidates = candidates.filter((p) => {
        const pr = sanitizePrice(p.price);
        return pr !== null && pr <= maxBudget;
      });
    }

    const picked = candidates.slice(0, 3);
    const summary =
      picked.length > 0
        ? picked
            .map(
              (p) =>
                `• **${p.brand} ${p.name}** (${p.subcategory}, ${p.quantity}) — **${formatINR(p.price)}**`
            )
            .join('\n')
        : 'No matching products found under the requested filters in the local catalog.';

    return {
      mode: 'local_rule_based',
      disclosure: this.disclosure,
      intent: 'recommend',
      answerMarkdown: `${summary}\n\n*Ask about ingredients, price differences, missing metadata, or comparing two products.*`,
      referencedProductIds: picked.map((p) => p.id),
      missingFields: [],
    };
  }
}

export const defaultBeautyAssistant: BeautyAssistantProvider = new RuleBasedBeautyAssistant();
