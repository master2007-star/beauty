import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppErrorBoundary } from '../../components/AppErrorBoundary';
import { NotFoundPage } from '../../pages/NotFoundPage';

describe('recovery states', () => {
  it('offers discovery, search, and popular tools from the not-found page', () => {
    render(<MemoryRouter><NotFoundPage /></MemoryRouter>);
    expect(screen.getByRole('button', { name: /back to discovery/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /search products/i })).toHaveAttribute('href', '/search');
    expect(screen.getByRole('link', { name: /compare products/i })).toHaveAttribute('href', '/compare');
    expect(screen.getByRole('link', { name: /routine builder/i })).toHaveAttribute('href', '/routines');
  });

  it('catches render errors and offers reload and home recovery', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = () => { throw new Error('render failure'); };
    render(<MemoryRouter><AppErrorBoundary><Broken /></AppErrorBoundary></MemoryRouter>);
    expect(screen.getByRole('alert')).toHaveTextContent(/unexpected error/i);
    expect(screen.getByRole('button', { name: /reload page/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to discovery/i })).toHaveAttribute('href', '/');
    errorSpy.mockRestore();
  });
});
