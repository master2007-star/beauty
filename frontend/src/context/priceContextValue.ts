import { createContext } from 'react';
import type { Product } from '../types';

export interface PriceContextType {
  products: Product[];
  liveUpdatedLabel?: string;
  isLiveLoaded: boolean;
  isSyncingSnapshot: boolean;
  observationVersion: number;
  syncLocalSnapshot: () => Promise<boolean>;
  recordObservation: (input: {
    productId: string;
    retailer: string;
    observedPrice: number;
    originalMrp?: number | null;
    note?: string;
  }) => Promise<{ success: boolean; error?: string }>;
}

export const PriceContext = createContext<PriceContextType | null>(null);
