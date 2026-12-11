import { createContext } from 'react';
import { PRODUCTS_DATA } from '../data/products';

export function canWishlistProduct(id: string) {
  return PRODUCTS_DATA.some(product => product.id === id);
}

export interface WishlistState {
  wishlist: string[];
  toggleWishlist: (id: string) => void;
  clearWishlist: () => void;
  isWishlisted: (id: string) => boolean;
  wishlistCount: number;
  syncStatus: 'guest' | 'loading' | 'synced' | 'error';
}

export const WishlistContext = createContext<WishlistState | null>(null);
