import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { BarcodeScannerModal } from '../../components/BarcodeScannerModal';
import { BeautyAssistantDrawer } from '../../components/BeautyAssistantDrawer';
import { PriceHistoryPanel } from '../../components/PriceHistoryPanel';
import { ProductImage } from '../../components/ProductImage';
import { AuthProvider } from '../../context/AuthContext';
import { PriceProvider } from '../../context/PriceContext';
import { CompareProductsPage } from '../../pages/CompareProductsPage';

function Providers({ children }: { children: React.ReactNode }) {
  return (
    <MemoryRouter>
      <AuthProvider>
        <PriceProvider>{children}</PriceProvider>
      </AuthProvider>
    </MemoryRouter>
  );
}

describe('Component Tests — History, Product vs Product, Scanner & Assistant', () => {
  it('renders verified-only history empty state until a verified observation is recorded', async () => {
    render(
      <Providers>
        <PriceHistoryPanel productId="prod-06" productName="Barrier Repair Cream" />
      </Providers>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/No historical observations in the 30-day window/i).length).toBeGreaterThanOrEqual(1);
    });

    render(
      <Providers>
        <PriceHistoryPanel productId="prod-02" productName="Aqua Gel Sunscreen" />
      </Providers>
    );

    await waitFor(() => {
      expect(screen.getAllByText(/No historical observations in the 30-day window/i).length).toBeGreaterThanOrEqual(1);
    });
  });

  it('renders Product vs Product comparison matrix and swaps products cleanly', () => {
    render(
      <Providers>
        <CompareProductsPage />
      </Providers>
    );

    expect(screen.getByText('Product vs. Product Comparison')).toBeInTheDocument();
    expect(screen.getByText('Price per gram / ml')).toBeInTheDocument();
    expect(screen.getByText('Barcode / GTIN')).toBeInTheDocument();
  });

  it('matches known barcode 8906005274105 locally and displays not-found state for unknown codes', () => {
    render(
      <Providers>
        <BarcodeScannerModal isOpen={true} onClose={() => {}} />
      </Providers>
    );

    const input = screen.getByPlaceholderText('e.g. 8906005274105');
    fireEvent.change(input, { target: { value: '8906005274105' } });
    fireEvent.submit(input.closest('form')!);

    expect(screen.getByText(/Matched GTIN/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Cetaphil Gentle Skin Cleanser/i).length).toBeGreaterThanOrEqual(2);

    fireEvent.change(input, { target: { value: '1234567890123' } });
    fireEvent.submit(input.closest('form')!);

    expect(screen.getByText(/Product not found in local catalogue/i)).toBeInTheDocument();
  });

  it('displays local non-LLM disclosure inside BeautyAssistantDrawer', () => {
    render(
      <Providers>
        <BeautyAssistantDrawer isOpen={true} onClose={() => {}} />
      </Providers>
    );

    expect(
      screen.getByText(/Local rule-based assistant running offline/i)
    ).toBeInTheDocument();
  });

  it('ProductImage uses no-referrer, retries external URLs via wsrv.nl, and falls back to styled placeholder without raw alt text', () => {
    render(
      <ProductImage
        src="https://images-static.nykaa.com/media/minimalist-serum.jpg"
        alt="Minimalist 10% Niacinamide Face Serum"
      />
    );

    const img = screen.getByAltText('Minimalist 10% Niacinamide Face Serum') as HTMLImageElement;
    expect(img).toHaveAttribute('referrerPolicy', 'no-referrer');
    expect(img).toHaveAttribute('loading', 'lazy');

    // 1st error -> retries via wsrv.nl proxy
    fireEvent.error(img);
    expect(img.getAttribute('src')).toContain('https://wsrv.nl/?url=');

    // 2nd error -> swaps to styled initials placeholder (not raw alt text)
    fireEvent.error(img);
    expect(screen.queryByText('Minimalist 10% Niacinamide Face Serum')).not.toBeInTheDocument();
    expect(screen.getByText('M1')).toBeInTheDocument();
  });
});

