import {
  useState,
  useEffect,
  useCallback,
  useRef,
  createContext,
  useContext,
  createElement,
  type ReactNode,
} from 'react';
import { useAuth } from './useAuth';
import { useCatalogue } from './useCatalogue';
import { db, upsertLocalWishlistRecord } from '../lib/db';
import { formatINR, formatObservationDate, sanitizePrice } from '../lib/validation';
import type { PriceAlertNotification, TrackedProduct, User } from '../types';
import { getAccountShopping, saveAccountShopping } from '../utils/api';

const TRACKING_STORAGE_KEY = 'pricewise_beauty_tracked';
const ALERTS_STORAGE_KEY = 'pricewise_beauty_alerts';

function getBrowserNotificationStatus(): 'unsupported' | NotificationPermission {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

function dispatchActiveTabNotification(title: string, body: string) {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
  if (Notification.permission === 'granted' && document.visibilityState === 'visible') {
    try {
      new Notification(title, { body });
    } catch {
      // Browser blocked Notification constructor
    }
  }
}

function readStorageArray<T>(key: string): T[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    return Array.isArray(value) ? (value as T[]) : [];
  } catch {
    return [];
  }
}

function useTrackerState({
  accountKey,
  alertKey,
  user,
}: {
  accountKey: string;
  alertKey: string;
  user: User | null;
}) {
  const [trackingSyncStatus, setTrackingSyncStatus] = useState(user ? 'loading' : 'guest');
  const [notificationPermission, setNotificationPermission] = useState<
    'unsupported' | NotificationPermission
  >(() => getBrowserNotificationStatus());
  const ready = useRef(!user);
  const activeOwner = useRef(user?.id);
  const pendingSaves = useRef(Promise.resolve());
  const { products: PRODUCTS_DATA } = useCatalogue();

  const [trackedProducts, setTrackedProducts] = useState<TrackedProduct[]>(() =>
    readStorageArray<TrackedProduct>(accountKey)
  );

  const [alerts, setAlerts] = useState<PriceAlertNotification[]>(() =>
    readStorageArray<PriceAlertNotification>(alertKey)
  );
  const alertsRef = useRef(alerts);
  const notifiedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    alertsRef.current = alerts;
  }, [alerts]);

  useEffect(() => {
    activeOwner.current = user?.id;
    if (!user) {
      ready.current = true;
      return;
    }

    let cancelled = false;
    ready.current = false;
    void (async () => {
      const result = await getAccountShopping();
      if (cancelled) return;
      if (result.error) {
        setTrackingSyncStatus('error');
        ready.current = true;
        return;
      }
      setTrackedProducts(result.trackedProducts);
      setAlerts(result.alerts);
      ready.current = true;
      setTrackingSyncStatus('synced');
    })();

    return () => {
      cancelled = true;
    };
  }, [accountKey, alertKey, user]);

  useEffect(() => {
    if (!user || !ready.current) return;
    const owner = user.id;
    const timer = setTimeout(() => {
      setTrackingSyncStatus('loading');
      pendingSaves.current = pendingSaves.current.then(async () => {
        if (activeOwner.current !== owner) return;
        const result = await saveAccountShopping(trackedProducts, alerts);
        if (activeOwner.current === owner) setTrackingSyncStatus(result.success ? 'synced' : 'error');
      });
    }, 600);
    return () => clearTimeout(timer);
  }, [trackedProducts, alerts, user]);

  useEffect(() => {
    try {
      localStorage.setItem(accountKey, JSON.stringify(trackedProducts));
    } catch {
      // Safe storage fallback
    }
  }, [trackedProducts, accountKey]);

  useEffect(() => {
    try {
      localStorage.setItem(alertKey, JSON.stringify(alerts));
    } catch {
      // Safe storage fallback
    }
  }, [alerts, alertKey]);

  const requestNotificationPermission = useCallback(async () => {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') {
      setNotificationPermission('unsupported');
      return 'unsupported' as const;
    }
    try {
      const perm = await Notification.requestPermission();
      setNotificationPermission(perm);
      return perm;
    } catch {
      return Notification.permission;
    }
  }, []);

  const startTracking = useCallback(
    (
      productId: string,
      targetPrice: number,
      note?: string
    ): { success: boolean; message: string } => {
      const cleanTarget = sanitizePrice(targetPrice);
      if (cleanTarget === null) {
        return {
          success: false,
          message: 'Target price must be a positive INR number greater than ₹0.',
        };
      }

      const product = PRODUCTS_DATA.find((p) => p.id === productId);
      if (!product) {
        return { success: false, message: 'Product not found in local catalogue.' };
      }

      const nowIso = new Date().toISOString();
      const roundedTarget = Math.round(cleanTarget);

      setTrackedProducts((prev) => {
        const existingIdx = prev.findIndex((item) => item.productId === productId);
        if (existingIdx >= 0) {
          const updated = [...prev];
          updated[existingIdx] = {
            ...updated[existingIdx],
            targetPrice: roundedTarget,
            note: note !== undefined ? note : updated[existingIdx].note,
            isTracking: true,
          };
          return updated;
        }
        return [
          {
            id: `track-${Date.now()}`,
            productId,
            targetPrice: roundedTarget,
            currency: 'INR',
            isTracking: true,
            addedAt: nowIso,
            note,
          },
          ...prev,
        ];
      });

      void upsertLocalWishlistRecord({
        productId,
        addedAt: nowIso,
        targetPrice: roundedTarget,
        alertEnabled: true,
        note,
      });

      const currentPrice = sanitizePrice(product.price);
      if (currentPrice !== null && currentPrice <= roundedTarget) {
        const bestOffer = product.storeOffers.find(
          (o) => o.inStock && sanitizePrice(o.price) === currentPrice
        );
        const bestStore = bestOffer?.storeName ?? product.storeOffers[0]?.storeName ?? 'Catalogued Store';
        const message = `Target reached: ${product.name} is recorded at ${formatINR(currentPrice)} on ${bestStore} (Target: ${formatINR(roundedTarget)}).`;
        const dedupeKey = `${productId}:${currentPrice}`;
        const hasDuplicate =
          notifiedKeysRef.current.has(dedupeKey) ||
          alertsRef.current.some(
            (a) =>
              a.productId === productId &&
              a.currentPrice === currentPrice &&
              a.alertType === 'target_reached'
          );

        if (!hasDuplicate) {
          notifiedKeysRef.current.add(dedupeKey);
          const newAlert: PriceAlertNotification = {
            id: `alert-${productId}-${Date.now()}`,
            trackingId: `track-${productId}`,
            productId,
            productName: product.name,
            productImage: product.image,
            alertType: 'target_reached',
            currentPrice,
            targetPrice: roundedTarget,
            storeName: bestStore,
            message,
            timestamp: nowIso,
            isRead: false,
            deliveryStatus: 'in_app_delivered',
          };
          void db.alerts.put(newAlert).catch(() => {});
          setAlerts((prev) =>
            prev.some(
              (a) =>
                a.productId === productId &&
                a.currentPrice === currentPrice &&
                a.alertType === 'target_reached'
            )
              ? prev
              : [newAlert, ...prev]
          );
          dispatchActiveTabNotification('PriceWise Beauty Alert', message);
        }
      }

      return {
        success: true,
        message: `Tracking '${product.name}' at target ${formatINR(roundedTarget)} (checked against local stored observations).`,
      };
    },
    [PRODUCTS_DATA]
  );

  const toggleAlertEnabled = useCallback((productId: string) => {
    setTrackedProducts((prev) =>
      prev.map((item) => {
        if (item.productId !== productId) return item;
        const nextEnabled = !item.isTracking;
        void db.wishlist.update(productId, { alertEnabled: nextEnabled }).catch(() => {});
        return { ...item, isTracking: nextEnabled };
      })
    );
  }, []);

  const updateTargetPrice = useCallback((productId: string, newTargetPrice: number): boolean => {
    const clean = sanitizePrice(newTargetPrice);
    if (clean === null) return false;
    const rounded = Math.round(clean);
    setTrackedProducts((prev) =>
      prev.map((item) =>
        item.productId === productId ? { ...item, targetPrice: rounded } : item
      )
    );
    return true;
  }, []);

  const stopTracking = useCallback((productId: string) => {
    setTrackedProducts((prev) => prev.filter((item) => item.productId !== productId));
    void db.wishlist
      .update(productId, { alertEnabled: false, targetPrice: null })
      .catch(() => {});
  }, []);

  const isTracking = useCallback(
    (productId: string) =>
      trackedProducts.some((item) => item.productId === productId && item.isTracking),
    [trackedProducts]
  );

  const getTrackedRecord = useCallback(
    (productId: string) => trackedProducts.find((item) => item.productId === productId),
    [trackedProducts]
  );

  const getTargetPrice = useCallback(
    (productId: string): number | undefined => {
      const record = trackedProducts.find(
        (item) => item.productId === productId && item.isTracking
      );
      return record?.targetPrice;
    },
    [trackedProducts]
  );

  const isTargetReached = useCallback(
    (productId: string): boolean => {
      const record = trackedProducts.find(
        (item) => item.productId === productId && item.isTracking
      );
      if (!record || !record.targetPrice) return false;
      const product = PRODUCTS_DATA.find((p) => p.id === productId);
      const current = product ? sanitizePrice(product.price) : null;
      return current !== null && current <= record.targetPrice;
    },
    [trackedProducts, PRODUCTS_DATA]
  );

  const activeTargetHitCount = trackedProducts.filter((item) => {
    if (!item.isTracking || !item.targetPrice) return false;
    const product = PRODUCTS_DATA.find((p) => p.id === item.productId);
    const current = product ? sanitizePrice(product.price) : null;
    return current !== null && current <= item.targetPrice;
  }).length;

  useEffect(() => {
    if (!ready.current || PRODUCTS_DATA.length === 0) return;
    trackedProducts.forEach((item) => {
      if (!item.isTracking || !item.targetPrice) return;
      const product = PRODUCTS_DATA.find((p) => p.id === item.productId);
      const current = product ? sanitizePrice(product.price) : null;
      if (product && current !== null && current <= item.targetPrice) {
        const dedupeKey = `${item.productId}:${current}`;
        const alreadyAlerted =
          notifiedKeysRef.current.has(dedupeKey) ||
          alertsRef.current.some(
            (a) =>
              a.productId === item.productId &&
              a.currentPrice === current &&
              a.alertType === 'target_reached'
          );
        if (alreadyAlerted) return;

        notifiedKeysRef.current.add(dedupeKey);
        const bestStore =
          product.storeOffers.find((o) => sanitizePrice(o.price) === current)?.storeName ??
          product.storeOffers[0]?.storeName ??
          'Lowest Store';
        const nowIso = new Date().toISOString();
        const message = `Target Price Hit: ${product.name} is ${formatINR(current)} at ${bestStore} (Target: ${formatINR(item.targetPrice)}, ${formatObservationDate(nowIso)}).`;
        const newAlert: PriceAlertNotification = {
          id: `alert-hit-${item.productId}-${Date.now()}`,
          trackingId: item.id,
          productId: item.productId,
          productName: product.name,
          productImage: product.image,
          alertType: 'target_reached',
          currentPrice: current,
          targetPrice: item.targetPrice,
          storeName: bestStore,
          message,
          timestamp: nowIso,
          isRead: false,
          deliveryStatus: 'in_app_delivered',
        };
        void db.alerts.put(newAlert).catch(() => {});
        dispatchActiveTabNotification('PriceWise Target Hit', message);
        setAlerts((prev) =>
          prev.some(
            (a) =>
              a.productId === item.productId &&
              a.currentPrice === current &&
              a.alertType === 'target_reached'
          )
            ? prev
            : [newAlert, ...prev]
        );
      }
    });
  }, [PRODUCTS_DATA, trackedProducts]);

  const markAlertAsRead = useCallback((alertId: string) => {
    setAlerts((prev) => prev.map((a) => (a.id === alertId ? { ...a, isRead: true } : a)));
  }, []);

  const markAllAlertsAsRead = useCallback(() => {
    setAlerts((prev) => prev.map((a) => ({ ...a, isRead: true })));
  }, []);

  const clearAlert = useCallback((alertId: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== alertId));
    void db.alerts.delete(alertId).catch(() => {});
  }, []);

  const unreadAlertCount = alerts.filter((a) => !a.isRead).length;

  return {
    trackingSyncStatus,
    trackedProducts,
    alerts,
    unreadAlertCount,
    activeTargetHitCount,
    notificationPermission,
    requestNotificationPermission,
    startTracking,
    toggleAlertEnabled,
    updateTargetPrice,
    stopTracking,
    isTracking,
    getTrackedRecord,
    getTargetPrice,
    isTargetReached,
    markAlertAsRead,
    markAllAlertsAsRead,
    clearAlert,
  };
}

const TrackerContext = createContext<ReturnType<typeof useTrackerState> | null>(null);

function PriceTrackerProviderInner({
  accountKey,
  alertKey,
  user,
  children,
}: {
  accountKey: string;
  alertKey: string;
  user: User | null;
  children?: ReactNode;
}) {
  const value = useTrackerState({ accountKey, alertKey, user });
  return createElement(TrackerContext.Provider, { value }, children);
}

export function PriceTrackerProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const accountKey = user ? `${TRACKING_STORAGE_KEY}:user:${user.id}` : TRACKING_STORAGE_KEY;
  const alertKey = user ? `${ALERTS_STORAGE_KEY}:user:${user.id}` : ALERTS_STORAGE_KEY;
  return createElement(
    PriceTrackerProviderInner,
    { key: accountKey, accountKey, alertKey, user },
    children
  );
}
export function usePriceTracker() {
  const state = useContext(TrackerContext);
  if (!state) throw new Error('PriceTrackerProvider is missing');
  return state;
}
