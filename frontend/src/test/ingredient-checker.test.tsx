import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { IngredientCheckerPage } from '../pages/IngredientCheckerPage';

vi.mock('../hooks/useCatalogue', () => ({
  useCatalogue: () => ({ products: [] }),
}));

it('explains the empty state and labels local ingredient guidance honestly', () => {
  render(<MemoryRouter><IngredientCheckerPage /></MemoryRouter>);

  expect(screen.getByLabelText('Paste or type an ingredient list')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('Add an ingredient list');
  expect(screen.getByText(/not a verified assessment/i)).toBeInTheDocument();
  expect(screen.getByText(/does not diagnose or treat/i)).toBeInTheDocument();
});

it('announces ingredient explanations and identifies names outside the local guide', () => {
  render(<MemoryRouter><IngredientCheckerPage /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Paste or type an ingredient list'), {
    target: { value: 'Glycerin, Mystery Extract' },
  });

  expect(screen.getByRole('status')).toHaveTextContent('2 ingredients checked');
  expect(screen.getByRole('heading', { name: 'Glycerin' })).toBeInTheDocument();
  expect(screen.getByText('Not in guide')).toBeInTheDocument();
  expect(screen.getByText('Mystery Extract')).toBeInTheDocument();
});
