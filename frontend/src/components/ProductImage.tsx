import { useState, type ImgHTMLAttributes } from 'react';
import { Sparkles } from 'lucide-react';

interface ProductImageProps extends ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  alt: string;
  compact?: boolean;
}

function getInitials(alt: string): string {
  const words = alt
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'PW';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function resolveBaseSrc(src: string): string {
  if (!src) return '';
  if (src.startsWith('/images/')) {
    const base = import.meta.env.BASE_URL || '/';
    return `${base.endsWith('/') ? base : `${base}/`}${src.slice(1)}`;
  }
  return src;
}

/**
 * Shared product media:
 * - Bypasses retailer hotlink protection via referrerPolicy="no-referrer"
 * - Retries failed external images through wsrv.nl proxy before showing a styled placeholder
 * - Resolves local /images/ paths against BASE_URL for GitHub Pages (/beauty/)
 */
export function ProductImage({
  src,
  alt,
  className = '',
  compact = false,
  loading = 'lazy',
  onError,
  ...props
}: ProductImageProps) {
  const [proxyAttemptedFor, setProxyAttemptedFor] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const baseSrc = resolveBaseSrc(src);
  const isExternal = /^https?:\/\//i.test(baseSrc);
  const usingProxy = isExternal && proxyAttemptedFor === src && failedSrc !== src;
  const activeSrc = usingProxy
    ? `https://wsrv.nl/?url=${encodeURIComponent(baseSrc)}`
    : baseSrc;
  const unavailable = !baseSrc || failedSrc === src;

  return (
    <span
      className={`relative block overflow-hidden bg-cream ${className}`}
      title={props.title}
      data-product-image={src}
    >
      {unavailable ? (
        <span
          role="img"
          aria-label={alt}
          className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-watermelon-50 via-cream to-lime-50 p-3 text-forest-800"
        >
          <span
            aria-hidden="true"
            className={`grid place-items-center rounded-2xl border border-watermelon-200/80 bg-white/90 font-editorial font-bold text-watermelon-600 shadow-xs ${
              compact ? 'h-9 w-9 text-xs' : 'h-12 w-12 text-base'
            }`}
          >
            {getInitials(alt)}
          </span>
          {!compact && (
            <span aria-hidden="true" className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-widest text-forest-600">
              <Sparkles className="h-3 w-3 text-watermelon-500" />
              PriceWise Beauty
            </span>
          )}
        </span>
      ) : (
        <img
          {...props}
          loading={loading}
          referrerPolicy="no-referrer"
          src={activeSrc}
          alt={alt}
          decoding="async"
          className="block h-full w-full object-cover object-center"
          onError={(event) => {
            if (isExternal && proxyAttemptedFor !== src) {
              setProxyAttemptedFor(src);
              return;
            }
            setFailedSrc(src);
            onError?.(event);
          }}
        />
      )}
    </span>
  );
}
