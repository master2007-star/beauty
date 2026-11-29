import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PRODUCTS_DATA } from '../data/products';
import { addToWatchlist, getUserWatchlist, removeFromWatchlist } from '../utils/api';
import { useAuth, WishlistContext, type WishlistState } from './contextObjects';

const GUEST_KEY = 'pricewise_beauty_wishlist';

function readWishlist(key: string, fallback: string[] = []) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    return Array.isArray(value)
      ? value.filter(
          (id): id is string =>
            typeof id === 'string' && PRODUCTS_DATA.some((product) => product.id === id)
        )
      : fallback;
  } catch {
    return fallback;
  }
}

export function WishlistProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id;
  const key = userId ? `${GUEST_KEY}:user:${userId}` : GUEST_KEY;
  const [wishlist, setWishlist] = useState<string[]>(() => readWishlist(key));
  const [syncStatus, setSyncStatus] = useState<WishlistState['syncStatus']>(
    userId ? 'loading' : 'guest'
  );
  const revision = useRef(0);
  const writes = useRef(Promise.resolve());
  const activeOwner = useRef(userId);

  useEffect(() => {
    activeOwner.current = userId;
    let cancelled = false;
    revision.current++;
    const thisRevision = revision.current;

    if (!userId) {
      void Promise.resolve().then(() => {
        if (cancelled) return;
        setWishlist(readWishlist(GUEST_KEY));
        setSyncStatus('guest');
      });
      return () => {
        cancelled = true;
      };
    }

    void (async () => {
      const cached = readWishlist(key);
      if (!cancelled) {
        setWishlist(cached);
        setSyncStatus('loading');
      }
      const result = await getUserWatchlist();
      if (cancelled || thisRevision !== revision.current) return;
      if (result.error) {
        setSyncStatus('error');
        return;
      }
      const ids = result.items
        .map((item) => item.catalogue_id)
        .filter(
          (id): id is string =>
            Boolean(id) && PRODUCTS_DATA.some((product) => product.id === id)
        );
      setWishlist(ids);
      localStorage.setItem(key, JSON.stringify(ids));
      setSyncStatus('synced');
    })();

    return () => {
      cancelled = true;
    };
  }, [key, userId]);

  function toggleWishlist(id: string) {
    if (!PRODUCTS_DATA.some((product) => product.id === id)) return;
    const owner = userId;
    const removing = wishlist.includes(id);
    const next = removing ? wishlist.filter((item) => item !== id) : [...wishlist, id];
    revision.current++;
    setWishlist(next);
    localStorage.setItem(key, JSON.stringify(next));
    if (owner) {
      setSyncStatus('loading');
      writes.current = writes.current
        .then(async () => {
          if (owner !== activeOwner.current) return;
          const result = removing ? await removeFromWatchlist(id) : await addToWatchlist(id);
          if (owner === activeOwner.current) setSyncStatus(result.success ? 'synced' : 'error');
        })
        .catch(() => setSyncStatus('error'));
    }
  }

  function clearWishlist() {
    const owner = userId;
    const ids = wishlist;
    revision.current++;
    setWishlist([]);
    localStorage.setItem(key, JSON.stringify([]));
    if (owner && ids.length) {
      setSyncStatus('loading');
      writes.current = writes.current
        .then(async () => {
          if (owner !== activeOwner.current) return;
          const results = await Promise.all(ids.map((id) => removeFromWatchlist(id)));
          if (owner === activeOwner.current) {
            setSyncStatus(results.every((result) => result.success) ? 'synced' : 'error');
          }
        })
        .catch(() => setSyncStatus('error'));
    }
  }

  return (
    <WishlistContext.Provider
      value={{
        wishlist,
        toggleWishlist,
        clearWishlist,
        isWishlisted: (id) => wishlist.includes(id),
        wishlistCount: wishlist.length,
        syncStatus,
      }}
    >
      {children}
    </WishlistContext.Provider>
  );
}
