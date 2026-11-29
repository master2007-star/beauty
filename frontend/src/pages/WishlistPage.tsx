import { Heart } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ProductCard } from '@/components/ProductCard';
import { ProductQuickModal } from '@/components/ProductQuickModal';
import { useCatalogue } from '@/context/contextObjects';
import { useWishlistState } from '@/context/contextObjects';
import type { Product } from '@/types';

export function WishlistPage() {
  const { products } = useCatalogue();
  const { wishlist } = useWishlistState();
  const [quickProduct, setQuickProduct] = useState<Product | null>(null);

  const savedProducts = products.filter((p) => wishlist.includes(p.id));

  return (
    <div className="bg-[#F5F0EB] py-12 sm:py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-[0.18em] text-[#49353D] uppercase">
          <Heart className="h-4 w-4" />
          Saved Collection
        </div>
        <h1 className="font-editorial mt-2 text-4xl font-medium text-[#242124] sm:text-5xl">
          Your Wishlist
        </h1>

        {savedProducts.length === 0 ? (
          <div className="mt-10 rounded-[28px] border border-[#49353D]/12 bg-[#FFFCFA] p-12 text-center">
            <h2 className="font-editorial text-3xl font-medium text-[#242124]">
              Your wishlist is empty
            </h2>
            <p className="mt-2 text-sm text-[#242124]/70">
              Save skincare formulations to compare merchant offers and monitor price drops.
            </p>
            <Link
              to="/discover"
              className="mt-6 inline-flex rounded-full bg-[#49353D] px-6 py-3 text-xs font-semibold text-[#FFFCFA]"
            >
              Browse Products
            </Link>
          </div>
        ) : (
          <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {savedProducts.map((product, idx) => (
              <ProductCard
                key={product.id}
                product={product}
                index={idx}
                onQuickView={setQuickProduct}
              />
            ))}
          </div>
        )}
      </div>

      <ProductQuickModal product={quickProduct} onClose={() => setQuickProduct(null)} />
    </div>
  );
}
