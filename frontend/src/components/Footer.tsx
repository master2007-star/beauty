import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';

const CURRENT_YEAR = new Date().getFullYear();

export function Footer() {
  return (
    <footer className="border-t border-[#49353D]/15 bg-[#242124] text-[#F5F0EB]">
      <div className="mx-auto max-w-7xl px-6 py-16 lg:px-8">
        <div className="grid grid-cols-1 gap-12 md:grid-cols-12">
          <div className="md:col-span-5">
            <Link to="/" className="inline-block">
              <span className="font-editorial text-3xl font-medium tracking-tight text-[#FFFCFA]">
                PriceWise<span className="italic text-[#E5D7D3]"> Beauty</span>
              </span>
            </Link>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-[#E5D7D3]/80">
              An editorial skincare &amp; beauty price-intelligence house. We compare verified
              merchant offers, track historical lows, and surface transparent formulation dupes.
            </p>
            <p className="mt-6 text-xs tracking-wider text-[#E5D7D3]/55 uppercase">
              Zero fabricated prices · Transparent merchant links
            </p>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7">
            <div>
              <h3 className="text-xs font-semibold tracking-[0.16em] text-[#E5D7D3] uppercase">
                Discover
              </h3>
              <ul className="mt-4 space-y-3 text-sm text-[#F5F0EB]/80">
                <li>
                  <Link to="/discover" className="transition-colors hover:text-[#FFFCFA]">
                    All Products
                  </Link>
                </li>
                <li>
                  <Link to="/discover?category=skincare" className="transition-colors hover:text-[#FFFCFA]">
                    Skincare
                  </Link>
                </li>
                <li>
                  <Link to="/deals" className="transition-colors hover:text-[#FFFCFA]">
                    Verified Deals
                  </Link>
                </li>
                <li>
                  <Link to="/dupes" className="transition-colors hover:text-[#FFFCFA]">
                    Beauty Dupes
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold tracking-[0.16em] text-[#E5D7D3] uppercase">
                Account
              </h3>
              <ul className="mt-4 space-y-3 text-sm text-[#F5F0EB]/80">
                <li>
                  <Link to="/wishlist" className="transition-colors hover:text-[#FFFCFA]">
                    Saved Wishlist
                  </Link>
                </li>
                <li>
                  <Link to="/profile" className="transition-colors hover:text-[#FFFCFA]">
                    Beauty Profile
                  </Link>
                </li>
                <li>
                  <Link to="/deals" className="transition-colors hover:text-[#FFFCFA]">
                    Price Drop Alerts
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold tracking-[0.16em] text-[#E5D7D3] uppercase">
                Tracked Retailers
              </h3>
              <ul className="mt-4 space-y-3 text-sm text-[#F5F0EB]/80">
                {['Nykaa', 'Tira', 'Purplle', 'Amazon India', 'Myntra'].map((store) => (
                  <li key={store} className="inline-flex w-full items-center justify-between">
                    <span>{store}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-[#E5D7D3]/50" />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-14 flex flex-col items-start justify-between gap-4 border-t border-[#E5D7D3]/15 pt-8 text-xs text-[#E5D7D3]/60 sm:flex-row sm:items-center">
          <p>© {CURRENT_YEAR} PriceWise Beauty. Editorial price comparison platform.</p>
          <p>Prices reflect verified catalog &amp; live merchant checks when available.</p>
        </div>
      </div>
    </footer>
  );
}
