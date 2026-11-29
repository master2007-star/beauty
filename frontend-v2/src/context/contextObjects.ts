import { createContext, useContext } from 'react';
import type { Product, User } from '@/types';

export interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isAuthModalOpen: boolean;
  authModalMode: 'login' | 'register';
  openAuthModal: (mode?: 'login' | 'register') => void;
  closeAuthModal: () => void;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  register: (
    name: string,
    email: string,
    password: string
  ) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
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

export function useWishlistState() {
  const state = useContext(WishlistContext);
  if (!state) throw new Error('WishlistProvider is missing');
  return state;
}

export interface PriceContextType {
  products: Product[];
  liveUpdatedLabel?: string;
  isLiveLoaded: boolean;
}

export const PriceContext = createContext<PriceContextType | null>(null);

export function useCatalogue(): PriceContextType {
  const state = useContext(PriceContext);
  if (!state) {
    throw new Error('useCatalogue must be used within a PriceProvider');
  }
  return state;
}
