import { useContext } from 'react';
import { PriceContext } from '../context/priceContextValue';

export function useCatalogue() {
  const state = useContext(PriceContext);
  if (!state) throw new Error('PriceProvider is missing');
  return state;
}
