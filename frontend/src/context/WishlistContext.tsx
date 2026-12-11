import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  clearLocalWishlistRecords,
  getLocalWishlistRecords,
  removeLocalWishlistRecord,
  upsertLocalWishlistRecord,
} from '../lib/db';
import { addToWatchlist, getUserWatchlist, removeFromWatchlist } from '../utils/api';
import { useAuth } from '../hooks/useAuth';
import { canWishlistProduct, WishlistContext, type WishlistState } from './wishlistContextValue';

const GUEST_KEY = 'pricewise_beauty_wishlist';

function readWishlist(key: string, fallback: string[] = []) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    return Array.isArray(value)
      ? value.filter(
          (id): id is string =>
            typeof id === 'string' && canWishlistProduct(id)
        )
      : fallback;
  } catch {
    return fallback;
  }
}

export function WishlistProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const key = user ? `${GUEST_KEY}:user:${user.id}` : GUEST_KEY;
  const [wishlist, setWishlist] = useState<string[]>(() => readWishlist(GUEST_KEY));
  const [syncStatus, setSyncStatus] = useState<WishlistState['syncStatus']>('guest');
  const revision = useRef(0);
  const writes = useRef(Promise.resolve());
  const activeOwner = useRef(user?.id);

  useEffect(() => {
    activeOwner.current = user?.id;
    let cancelled = false;
    revision.current++;
    const thisRevision = revision.current;

    void (async () => {
      // Load from IndexedDB first, falling back to localStorage
      const idbRecords = await getLocalWishlistRecords();
      if (cancelled || thisRevision !== revision.current) return;

      const localIds = readWishlist(key);
      const idbIds = idbRecords
        .map((r) => r.productId)
        .filter((id) => canWishlistProduct(id));

      const mergedGuestIds = Array.from(new Set([...localIds, ...idbIds]));
      if (mergedGuestIds.length > 0 && !user) {
        setWishlist(mergedGuestIds);
        localStorage.setItem(key, JSON.stringify(mergedGuestIds));
      } else {
        setWishlist(localIds);
      }

      if (!user) {
        setSyncStatus('guest');
        return;
      }

      setSyncStatus('loading');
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
            typeof id === 'string' && canWishlistProduct(id)
        );
      setWishlist(ids);
      localStorage.setItem(key, JSON.stringify(ids));
      setSyncStatus('synced');
    })();

    return () => {
      cancelled = true;
    };
  }, [key, user]);

  function save(next: string[]) {
    setWishlist(next);
    localStorage.setItem(key, JSON.stringify(next));
  }

  function toggleWishlist(id: string) {
    if (!canWishlistProduct(id)) return;
    const removing = wishlist.includes(id);
    revision.current++;
    save(removing ? wishlist.filter((item) => item !== id) : [...wishlist, id]);

    if (removing) {
      void removeLocalWishlistRecord(id);
    } else {
      void upsertLocalWishlistRecord({
        productId: id,
        addedAt: new Date().toISOString(),
        targetPrice: null,
        alertEnabled: false,
      });
    }

    if (user) {
      const owner = user.id;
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
    const ids = wishlist;
    revision.current++;
    save([]);
    void clearLocalWishlistRecords();

    if (user) {
      const owner = user.id;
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
