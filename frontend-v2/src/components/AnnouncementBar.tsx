import { ArrowRight, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCatalogue } from '@/context/contextObjects';

export function AnnouncementBar() {
  const [dismissed, setDismissed] = useState(false);
  const { products } = useCatalogue();

  if (dismissed) return null;

  const dealCount = products.filter((p) => p.isBestDeal || p.dealTag).length;

  return (
    <div className="relative bg-[#49353D] px-4 py-2.5 text-center text-xs font-medium tracking-wide text-[#FFFCFA]">
      <div className="mx-auto flex max-w-7xl items-center justify-center gap-2 pr-6">
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#E5D7D3]" aria-hidden="true" />
        <span>
          Live merchant comparison across Nykaa, Tira, Purplle, Amazon &amp; Myntra ·{' '}
          <span className="font-semibold text-[#E5D7D3] tabular-nums">
            {dealCount} verified price drops
          </span>{' '}
          active
        </span>
        <Link
          to="/deals"
          className="ml-1 inline-flex items-center gap-1 underline decoration-[#E5D7D3]/60 underline-offset-4 transition-colors hover:text-[#E5D7D3]"
        >
          Explore Deals
          <ArrowRight className="h-3 w-3" />
        </Link>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss announcement"
        className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#E5D7D3]/80 transition-colors hover:bg-white/10 hover:text-[#FFFCFA]"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
