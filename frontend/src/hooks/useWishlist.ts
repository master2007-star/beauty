import { useContext } from 'react';
import { WishlistContext } from '../context/wishlistContextValue';

export function useWishlistState() {
  const state = useContext(WishlistContext);
  if (!state) throw new Error('WishlistProvider is missing');
  return state;
}

export function useWishlist() {
  return useWishlistState();
}
