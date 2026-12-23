import { describe, expect, it } from 'vitest';
import { PRODUCTS_DATA } from '../../data/products';
import {
  checkCompareCompatibility,
  evaluateProductMatch,
  findProductByBarcode,
  searchProductsLocal,
} from '../matching';
import { isValidGtin, parseGtinInput } from '../validation';

describe('matching.ts — Exact Product Matching Engine', () => {
  const dotAndKeySunscreen = PRODUCTS_DATA.find((p) => p.id === 'prod-01')!;
  const cetaphilCleanser = PRODUCTS_DATA.find((p) => p.id === 'prod-09')!;

  it('rejects invalid-checksum catalogue barcodes without a false match', () => {
    const matched = findProductByBarcode(PRODUCTS_DATA, '8906005274106');
    expect(matched).toBeUndefined();

    const res = evaluateProductMatch(cetaphilCleanser, { barcode: '8906005274106' });
    expect(res.compatible).toBe(false);

    const wrong = evaluateProductMatch(cetaphilCleanser, { barcode: '9999999999999' });
    expect(wrong.compatible).toBe(false);
  });

  it('validates supported GTIN checksums, UPC-A/EAN-13 equivalence, and manual input', () => {
    expect(isValidGtin('96385074')).toBe(true); // EAN-8
    expect(isValidGtin('036000291452')).toBe(true); // UPC-A
    expect(isValidGtin('0036000291452')).toBe(true); // equivalent EAN-13
    expect(isValidGtin('10012345000017')).toBe(true); // GTIN-14
    expect(isValidGtin('036000291453')).toBe(false);
    expect(isValidGtin('1234567890123')).toBe(false);
    expect(parseGtinInput(' 0360-0029-1452 ')).toBe('036000291452');
    expect(parseGtinInput('03600029145x')).toBeUndefined();
    expect(findProductByBarcode(PRODUCTS_DATA, '8906005274104')).toBeUndefined();

    const product = { ...cetaphilCleanser, barcode: '036000291452', officialUrl: undefined };
    expect(findProductByBarcode([product], '0036000291452')?.id).toBe(product.id);
  });

  it('rejects cross-brand mismatches and wrong-brand retailer URLs (Dot & Key vs Hyphen regression)', () => {
    const crossBrandUrlMatch = evaluateProductMatch(dotAndKeySunscreen, {
      productId: 'prod-01',
      brand: 'Dot & Key',
      name: 'Watermelon Cooling Sunscreen SPF 50+ PA++++',
      url: 'https://www.tirabeauty.com/product/hyphen-all-i-need-sunscreen-with-spf-50-pa-50-ml-7596462',
    });

    expect(crossBrandUrlMatch.compatible).toBe(false);
    expect(crossBrandUrlMatch.verdict).toBe('brand_mismatch');

    const explicitBrandMismatch = evaluateProductMatch(dotAndKeySunscreen, {
      brand: 'Minimalist',
      name: 'SPF 50 Sunscreen',
      quantity: '50 g',
    });
    expect(explicitBrandMismatch.compatible).toBe(false);
    expect(explicitBrandMismatch.verdict).toBe('brand_mismatch');
  });

  it('accepts an exact canonical official product URL with exact product identity and size', () => {
    const minimalist = PRODUCTS_DATA.find((p) => p.id === 'prod-03')!;
    const result = evaluateProductMatch(minimalist, {
      productId: minimalist.id,
      brand: minimalist.brand,
      name: '10% Niacinamide Face Serum with Zinc PCA',
      quantity: '30ml',
      url: `${minimalist.officialUrl}?variant=44802331148449`,
    });
    expect(result.compatible).toBe(true);
    expect(result.verdict).toBe('verified_match');
  });

  it('rejects incompatible sizes and units', () => {
    const wrongSize = evaluateProductMatch(dotAndKeySunscreen, {
      productId: 'prod-01',
      brand: 'Dot & Key',
      quantity: '200 g',
    });
    expect(wrongSize.compatible).toBe(false);
    expect(wrongSize.verdict).toBe('size_mismatch');

    const compat = checkCompareCompatibility(dotAndKeySunscreen, cetaphilCleanser);
    expect(compat.sizeCompatible).toBe(false);
    expect(compat.unitSame).toBe(false);
    expect(compat.warnings.length).toBeGreaterThan(0);
  });

  it('finds products via Fuse.js and barcode search cleanly', () => {
    expect(searchProductsLocal(PRODUCTS_DATA, '8906005274105')[0]?.id).not.toBe('prod-09');
    const niacinamideMatches = searchProductsLocal(PRODUCTS_DATA, 'Minimalist Niacinamide');
    expect(niacinamideMatches[0]?.id).toBe('prod-03');
  });

  it('keeps generic sunscreen search to sunscreen products only', () => {
    const sunscreens = searchProductsLocal(PRODUCTS_DATA, 'sunscreen');
    expect(sunscreens.length).toBeGreaterThan(0);
    expect(sunscreens.every((p) => /sunscreen|spf/i.test(`${p.name} ${p.subcategory}`))).toBe(true);
    expect(new Set(sunscreens.map(p => p.brand)).size).toBeGreaterThanOrEqual(8);
    expect(new Set(searchProductsLocal(PRODUCTS_DATA, 'spf').map(p => p.brand)).size).toBeGreaterThanOrEqual(2);
  });

  it('maps common product synonyms to catalogue-backed matches', () => {
    for (const query of ['sunblock', 'sun protection']) {
      expect(searchProductsLocal(PRODUCTS_DATA, query).map(p => p.id)).toEqual(
        expect.arrayContaining(['prod-01', 'prod-02'])
      );
    }
    expect(searchProductsLocal(PRODUCTS_DATA, 'moisturizer').length).toBeGreaterThan(0);
    expect(searchProductsLocal(PRODUCTS_DATA, 'face wash').length).toBeGreaterThan(0);
    expect(searchProductsLocal(PRODUCTS_DATA, 'serum').length).toBeGreaterThan(0);
  });

  it('ranks exact product-name matches before broad ingredient matches', () => {
    const results = searchProductsLocal(PRODUCTS_DATA, 'gentle skin cleanser');
    expect(results[0]?.id).toBe('prod-09');
  });

  it('finds ingredient-ish terms with a common one-character typo', () => {
    expect(searchProductsLocal(PRODUCTS_DATA, 'niaciamide').some((p) =>
      /niacinamide/i.test(`${p.name} ${p.keyIngredients.join(' ')}`)
    )).toBe(true);
  });

  it('does not verify ID-only or search-link offers without exact variant evidence', () => {
    const idOnly = evaluateProductMatch(dotAndKeySunscreen, { productId: 'prod-01' });
    expect(idOnly.verdict).toBe('possible_match');

    const searchLink = evaluateProductMatch(dotAndKeySunscreen, {
      brand: 'Dot & Key',
      name: 'Watermelon Cooling Sunscreen SPF 50+ PA++++',
      quantity: dotAndKeySunscreen.quantity,
      url: 'https://www.amazon.in/s?k=Dot+Key+Sunscreen',
    });
    expect(searchLink.verdict).toBe('possible_match');
  });
});
