import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeftRight, CheckCircle2, Scale } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ProductImage } from '../components/ProductImage';
import { useCatalogue } from '../hooks/useCatalogue';
import { checkCompareCompatibility } from '../lib/matching';
import {
  acceptedPriceRows,
  computePricePerUnit,
  computeVerifiedDiscount,
  extractGtinFromProduct,
  formatINR,
  normalizeAvailability,
  sanitizePrice,
} from '../lib/validation';
import { generateProductSlug } from '../utils/slug';

export function CompareProductsPage() {
  const { products } = useCatalogue();
  const [productAId, setProductAId] = useState<string>(products[0]?.id ?? '');
  const [productBId, setProductBId] = useState<string>(products[1]?.id ?? products[0]?.id ?? '');

  const productA = products.find((p) => p.id === productAId) ?? products[0];
  const productB = products.find((p) => p.id === productBId) ?? products[1] ?? products[0];
  const baselineA = sanitizePrice(productA?.price);
  const baselineB = sanitizePrice(productB?.price);
  const cheapestId =
    baselineA !== null && baselineB !== null && baselineA !== baselineB
      ? baselineA < baselineB ? productA?.id : productB?.id
      : null;

  const comparison = useMemo(() => {
    if (!productA || !productB) return null;
    const compat = checkCompareCompatibility(productA, productB);
    const unitA = computePricePerUnit(productA.price, productA.quantity);
    const unitB = computePricePerUnit(productB.price, productB.quantity);
    const discountA = computeVerifiedDiscount(productA.price, productA.originalPrice);
    const discountB = computeVerifiedDiscount(productB.price, productB.originalPrice);
    const sharedIngredients = productA.keyIngredients.filter((ing) =>
      productB.keyIngredients.some((other) => other.toLowerCase() === ing.toLowerCase())
    );
    return { compat, unitA, unitB, discountA, discountB, sharedIngredients };
  }, [productA, productB]);

  if (products.length < 2 || !productA || !productB || !comparison) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 text-center">
        <h1 className="font-editorial text-3xl text-olive-950">
          {products.length === 0 ? 'No products available to compare' : 'Choose another product to compare'}
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-sm text-olive-700">
          {products.length === 0
            ? 'The catalogue is empty right now. Browse search to find products when they become available.'
            : 'A side-by-side comparison needs at least two distinct catalogue products.'}
        </p>
        <Link to="/search" className="mt-5 inline-flex rounded-xl bg-olive-800 px-4 py-2.5 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive-800">
          Browse products
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 space-y-8">
      <div className="page-intro">
        <div className="inline-flex items-center gap-2 text-xs font-bold tracking-wider text-olive-700 uppercase">
          <Scale className="h-4 w-4 text-terracotta-500" />
          side by side
        </div>
        <h1 className="font-editorial mt-2 text-4xl font-bold text-olive-950 sm:text-5xl">
          Product vs. Product Comparison
        </h1>
        <p className="mt-2 text-sm text-olive-700">
          Compare pack size, unit price, ingredients and retailer observations.
        </p>
      </div>

      {/* Product Selectors */}
      <div className="grid grid-cols-1 items-center gap-4 rounded-3xl border border-olive-200 bg-white p-5 shadow-luxury-card md:grid-cols-11">
        <div className="min-w-0 md:col-span-5">
          <label htmlFor="compare-product-a" className="mb-1.5 block text-xs font-bold text-olive-700 uppercase">
            Product A
          </label>
          <select id="compare-product-a" aria-label="Product A"
            value={productA.id}
            onChange={(e) => setProductAId(e.target.value)}
            className="w-full rounded-xl border border-olive-200 bg-ivory-100 px-3.5 py-2.5 text-sm font-medium text-olive-950"
          >
            {products.map((p) => (
              <option key={p.id} value={p.id} disabled={p.id === productB.id}>
                {p.brand} — {p.name} ({p.quantity})
              </option>
            ))}
          </select>
        </div>

        <div className="flex justify-center md:col-span-1">
          <button
            type="button"
            onClick={() => {
              setProductAId(productB.id);
              setProductBId(productA.id);
            }}
            aria-label="Swap compared products"
            className="grid h-10 w-10 place-items-center rounded-full border border-olive-200 bg-ivory-200 text-olive-800 hover:bg-olive-800 hover:text-ivory focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive-800"
          >
            <ArrowLeftRight className="h-4 w-4" />
          </button>
        </div>

        <div className="min-w-0 md:col-span-5">
          <label htmlFor="compare-product-b" className="mb-1.5 block text-xs font-bold text-olive-700 uppercase">
            Product B
          </label>
          <select id="compare-product-b" aria-label="Product B"
            value={productB.id}
            onChange={(e) => setProductBId(e.target.value)}
            className="w-full rounded-xl border border-olive-200 bg-ivory-100 px-3.5 py-2.5 text-sm font-medium text-olive-950"
          >
            {products.map((p) => (
              <option key={p.id} value={p.id} disabled={p.id === productA.id}>
                {p.brand} — {p.name} ({p.quantity})
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="rounded-xl border border-olive-200 bg-ivory-100 px-4 py-3 text-xs text-olive-800">
        Prices shown are catalogue baseline/demo values, not live or verified retailer prices. Any “cheapest” highlight compares only these baseline values.
      </p>

      {/* Size & Variant Compatibility Banner */}
      {comparison.compat.warnings.length > 0 ? (
        <div className="flex items-start gap-3 rounded-2xl border border-terracotta-300 bg-terracotta-50 px-5 py-4 text-xs text-terracotta-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-terracotta-600" />
          <div>
            <p className="font-bold uppercase tracking-wide">Size &amp; Category Compatibility Note</p>
            <p className="mt-0.5">{comparison.compat.warnings.join(' ')}</p>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2.5 rounded-2xl border border-olive-300 bg-olive-50 px-5 py-3 text-xs font-medium text-olive-800">
          <CheckCircle2 className="h-4 w-4 text-olive-700" />
          Compatible category, measurement unit, and pack size for direct comparison.
        </div>
      )}

      {/* Comparison Matrix */}
      <div className="compare-matrix overflow-x-auto rounded-3xl border border-olive-200 bg-white shadow-luxury-card">
        <div className="grid grid-cols-1 divide-y divide-olive-100 md:grid-cols-3 md:divide-x md:divide-y-0">
          <div className="bg-ivory-100/70 p-5 text-xs font-bold tracking-wider text-olive-700 uppercase">
            Comparison Dimension
          </div>
          {[productA, productB].map((prod) => (
            <div key={prod.id} className="flex items-center gap-4 p-5">
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-olive-200 bg-ivory-50 p-1.5">
                <ProductImage src={prod.image} alt={prod.name} className="h-full w-full object-contain" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold tracking-wider text-terracotta-600 uppercase">
                  {prod.brand}
                </p>
                <Link
                  to={`/product/${prod.slug || generateProductSlug(prod)}`}
                  className="font-editorial line-clamp-2 text-lg font-bold text-olive-950 hover:text-terracotta-600"
                >
                  {prod.name}
                </Link>
              </div>
            </div>
          ))}
        </div>

        {[
          {
            label: `Catalogue Baseline Price${cheapestId ? ' (cheapest baseline)' : ''}`,
            valA: formatINR(productA.price),
            valB: formatINR(productB.price),
            mono: true,
          },
          {
            label: 'Price per gram / ml',
            valA: comparison.unitA?.formatted ?? 'Unit cost unavailable',
            valB: comparison.unitB?.formatted ?? 'Unit cost unavailable',
            mono: true,
          },
          {
            label: 'Catalogue MRP & Estimated Discount',
            valA: comparison.discountA
              ? `${formatINR(productA.originalPrice)} (-${comparison.discountA.percent}%)`
              : productA.originalPrice
                ? formatINR(productA.originalPrice)
                : 'MRP unavailable',
            valB: comparison.discountB
              ? `${formatINR(productB.originalPrice)} (-${comparison.discountB.percent}%)`
              : productB.originalPrice
                ? formatINR(productB.originalPrice)
                : 'MRP unavailable',
            mono: true,
          },
          {
            label: 'Pack Size / Category',
            valA: `${productA.quantity} · ${productA.subcategory}`,
            valB: `${productB.quantity} · ${productB.subcategory}`,
            mono: false,
          },
          {
            label: 'Formulation & Skin Type',
            valA: `${productA.productType ?? 'Formulation unspecified'} · ${productA.skinType ?? 'Skin type unspecified'}`,
            valB: `${productB.productType ?? 'Formulation unspecified'} · ${productB.skinType ?? 'Skin type unspecified'}`,
            mono: false,
          },
          {
            label: 'Barcode / GTIN',
            valA: extractGtinFromProduct(productA) ?? 'Not recorded',
            valB: extractGtinFromProduct(productB) ?? 'Not recorded',
            mono: true,
          },
          {
            label: 'Key Ingredients',
            valA:
              productA.keyIngredients.length > 0
                ? productA.keyIngredients.join(', ')
                : 'Ingredients unavailable',
            valB:
              productB.keyIngredients.length > 0
                ? productB.keyIngredients.join(', ')
                : 'Ingredients unavailable',
            mono: false,
          },
          {
            label: 'Stored Retailer Offers',
            valA: acceptedPriceRows(productA.storeOffers)
              .map(
                (o) =>
                  `${o.storeName}: ${sanitizePrice(o.price) !== null ? formatINR(o.price) : 'Price check pending'} (${normalizeAvailability(o.inStock, o.stockStatus).label})`
              )
              .join(' · '),
            valB: acceptedPriceRows(productB.storeOffers)
              .map(
                (o) =>
                  `${o.storeName}: ${sanitizePrice(o.price) !== null ? formatINR(o.price) : 'Price check pending'} (${normalizeAvailability(o.inStock, o.stockStatus).label})`
              )
              .join(' · '),
            mono: false,
          },
        ].map((row) => (
          <div
            key={row.label}
            className="grid grid-cols-1 divide-y divide-olive-100 border-t border-olive-100 md:grid-cols-3 md:divide-x md:divide-y-0"
          >
            <div className="bg-ivory-100/50 p-4 text-xs font-semibold text-olive-800">
              {row.label}
            </div>
              <div className={`break-words p-4 text-sm text-olive-950 ${cheapestId === productA.id && row.label.startsWith('Catalogue Baseline Price') ? 'bg-olive-50 font-bold ring-2 ring-inset ring-olive-500' : ''} ${row.mono ? 'price-numeric font-semibold' : ''}`}>
                {row.valA}
              </div>
              <div className={`break-words p-4 text-sm text-olive-950 ${cheapestId === productB.id && row.label.startsWith('Catalogue Baseline Price') ? 'bg-olive-50 font-bold ring-2 ring-inset ring-olive-500' : ''} ${row.mono ? 'price-numeric font-semibold' : ''}`}>
                {row.valB}
            </div>
          </div>
        ))}
      </div>

      {comparison.sharedIngredients.length > 0 && (
        <div className="rounded-2xl border border-olive-200 bg-olive-50/80 p-5 text-xs text-olive-900">
          <strong>Shared Catalogued Actives:</strong> {comparison.sharedIngredients.join(', ')}
        </div>
      )}
    </div>
  );
}
