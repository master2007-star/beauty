import React, { useState, useEffect, useCallback } from 'react';
import type { User } from '../types';
import {
  getCurrentUser,
  loginUser,
  registerUser,
  logoutUser,
  getAuthToken,
  syncWatchlist,
} from '../utils/api';
import { AuthContext } from './contextObjects';
import { WishlistProvider } from './WishlistContext';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');

  const syncLocalWishlistToBackend = useCallback(async () => {
    try {
      const stored = localStorage.getItem('pricewise_beauty_wishlist');
      if (stored) {
        const itemIds: string[] = JSON.parse(stored);
        if (Array.isArray(itemIds) && itemIds.length > 0) {
          const syncItems = itemIds.map((id) => ({ product_id: id }));
          const result = await syncWatchlist(syncItems);
          if (result.success) localStorage.setItem('pricewise_beauty_wishlist', '[]');
        }
      }
    } catch {
      // Non-blocking sync failure
    }
  }, []);

  const refreshUser = useCallback(async () => {
    if (!getAuthToken()) {
      setUser(null);
      setIsLoading(false);
      return;
    }

    try {
      const currentUser = await getCurrentUser();
      setUser(currentUser);
    } catch {
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!getAuthToken()) {
        if (active) {
          setUser(null);
          setIsLoading(false);
        }
        return;
      }
      try {
        const currentUser = await getCurrentUser();
        if (active) setUser(currentUser);
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const openAuthModal = (mode: 'login' | 'register' = 'login') => {
    setAuthModalMode(mode);
    setIsAuthModalOpen(true);
  };

  const closeAuthModal = () => {
    setIsAuthModalOpen(false);
  };

  const handleLogin = async (email: string, password: string) => {
    setIsLoading(true);
    const result = await loginUser(email, password);
    if (result.success && result.user) {
      // Auto-sync anonymous wishlist upon successful login
      await syncLocalWishlistToBackend();
      setUser(result.user);
      setIsAuthModalOpen(false);
      setIsLoading(false);
      return { success: true };
    }
    setIsLoading(false);
    return { success: false, error: result.error || 'Login failed' };
  };

  const handleRegister = async (name: string, email: string, password: string) => {
    setIsLoading(true);
    const result = await registerUser(name, email, password);
    if (result.success && result.user) {
      // Auto-sync anonymous wishlist upon successful registration
      await syncLocalWishlistToBackend();
      setUser(result.user);
      setIsAuthModalOpen(false);
      setIsLoading(false);
      return { success: true };
    }
    setIsLoading(false);
    return { success: false, error: result.error || 'Registration failed' };
  };

  const handleLogout = async () => {
    setIsLoading(true);
    await logoutUser();
    setUser(null);
    setIsLoading(false);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        isLoading,
        isAuthModalOpen,
        authModalMode,
        openAuthModal,
        closeAuthModal,
        login: handleLogin,
        register: handleRegister,
        logout: handleLogout,
        refreshUser,
      }}
    >
      <WishlistProvider>{children}</WishlistProvider>
    </AuthContext.Provider>
  );
};
