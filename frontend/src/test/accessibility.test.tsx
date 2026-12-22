import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import { Navbar } from '../components/Navbar';
import { AuthProvider } from '../context/AuthContext';
// @ts-expect-error Node built-ins are available in Vitest but omitted from browser app types.
import { readFileSync } from 'node:fs';
// @ts-expect-error Node built-ins are available in Vitest but omitted from browser app types.
import { resolve } from 'node:path';

declare const process: { cwd(): string };

it('keeps core keyboard and navigation accessibility affordances in place', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
  const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
  expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:/);
  expect(css).toContain('@media (prefers-reduced-motion: reduce)');
  expect(css).toMatch(/\.pw-desktop-nav a\s*\{[^}]*min-height:\s*44px/);
  expect(css).toMatch(/\.footer-top nav a\s*\{[^}]*min-height:\s*44px/);
  expect(html).toMatch(/<html lang="en">/);
  expect(html).toMatch(/<title>[^<]+<\/title>/);
  expect(html).toMatch(/<meta name="description" content="[^"]+"/);

  render(
    <AuthProvider>
      <MemoryRouter>
        <Navbar
          wishlistCount={0}
          unreadAlertCount={0}
          onOpenWishlist={() => {}}
          onOpenPriceAlerts={() => {}}
          onOpenSearch={() => {}}
          onOpenScanner={() => {}}
          onOpenAssistant={() => {}}
        />
      </MemoryRouter>
    </AuthProvider>,
  );
  expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main-content');
  for (const label of ['Search products', 'Scan a barcode', 'Wishlist, 0 saved', 'Your profile', 'Open menu']) {
    expect(screen.getByRole(label === 'Your profile' ? 'link' : 'button', { name: label })).toBeInTheDocument();
  }
});
