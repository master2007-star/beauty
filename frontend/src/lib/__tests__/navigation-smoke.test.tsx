import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { Footer } from '../../components/Footer';
import { Navbar } from '../../components/Navbar';
import { AuthProvider } from '../../context/AuthContext';

describe('feature navigation smoke test', () => {
  it('exposes tool routes on desktop, mobile menu, and footer', () => {
    render(
      <MemoryRouter>
        <AuthProvider>
          <Navbar
            wishlistCount={0}
            unreadAlertCount={0}
            onOpenWishlist={vi.fn()}
            onOpenPriceAlerts={vi.fn()}
            onOpenSearch={vi.fn()}
            onOpenScanner={vi.fn()}
            onOpenAssistant={vi.fn()}
          />
          <Footer />
        </AuthProvider>
      </MemoryRouter>
    );

    for (const [label, href] of [
      ['ingredients', '/ingredients'],
      ['routines', '/routines'],
      ['offers', '/offers'],
    ]) {
      expect(screen.getAllByRole('link', { name: new RegExp(label, 'i') }).some((link) => link.getAttribute('href') === href)).toBe(true);
    }
    expect(screen.getByRole('link', { name: /ingredient checker/i })).toHaveAttribute('href', '/ingredients');
    expect(screen.getByRole('link', { name: /offers & coupons/i })).toHaveAttribute('href', '/offers');
    expect(screen.getByRole('link', { name: /routine builder/i })).toHaveAttribute('href', '/routines');

    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(screen.getAllByRole('link', { name: /compare products/i }).some((link) => link.getAttribute('href') === '/compare')).toBe(true);
    expect(screen.getAllByRole('link', { name: /watchlist/i }).some((link) => link.getAttribute('href') === '/watchlist')).toBe(true);
    expect(screen.getByRole('button', { name: /price alerts/i })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /scan a barcode/i })).toHaveLength(2);
  });
});
