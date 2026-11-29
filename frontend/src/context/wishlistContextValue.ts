import { createContext } from 'react';

export interface WishlistState {
  wishlist: string[];
  toggleWishlist: (id: string) => void;
  clearWishlist: () => void;
  isWishlisted: (id: string) => boolean;
  wishlistCount: number;
  syncStatus: 'guest' | 'loading' | 'synced' | 'error';
}

export const WishlistContext = createContext<WishlistState | null>(null);
