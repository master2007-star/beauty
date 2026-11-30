import { ExternalLink } from 'lucide-react';
import type { Product } from '../types';
import { retailerNameFromUrl } from '../lib/retailers';
import { isProductSearchUrl } from '../utils/productLinks';

export function OfficialProductLink({ product, className = '' }: { product: Product; className?: string }) {
  if (!product.officialUrl) return null;
  const retailerName = retailerNameFromUrl(product.officialUrl);
  const linkLabel = product.officialUrlKind === 'retailer'
    ? isProductSearchUrl(product.officialUrl) ? `Search ${retailerName || 'retailer'}` : `Product page on ${retailerName || 'retailer'}`
    : 'Official product page';
  return (
    <a
      href={product.officialUrl}
      target="_blank"
      rel="noopener noreferrer"
      title={product.officialUrlNote || `${product.brand} ${product.name}`}
      className={`inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:text-rose-900 ${className}`}
    >
      {linkLabel}
      <ExternalLink className="h-3.5 w-3.5" />
    </a>
  );
}
