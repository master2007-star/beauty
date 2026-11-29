import { AnimatePresence, motion } from 'motion/react';
import { Heart, Menu, Search, User, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/contextObjects';
import { useWishlistState } from '@/context/contextObjects';

interface NavbarProps {
  onOpenAuth: () => void;
}

const NAV_ITEMS = [
  { label: 'Discover', to: '/discover' },
  { label: 'Deals', to: '/deals' },
  { label: 'Beauty Dupes', to: '/dupes' },
];

export function Navbar({ onOpenAuth }: NavbarProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const { isAuthenticated, user } = useAuth();
  const { wishlist } = useWishlistState();

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    setSearchOpen(false);
    setMobileOpen(false);
    navigate(trimmed ? `/discover?q=${encodeURIComponent(trimmed)}` : '/discover');
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#49353D]/12 bg-[#F5F0EB]/90 backdrop-blur-md">
      <div className="mx-auto flex h-18 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Left: Mobile menu + Desktop links */}
        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="rounded-full p-2 text-[#242124] transition-colors hover:bg-[#E5D7D3]/60 lg:hidden"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>

          <nav className="hidden items-center gap-7 lg:flex" aria-label="Primary">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `text-xs font-medium tracking-[0.14em] uppercase transition-colors ${
                    isActive
                      ? 'text-[#49353D] underline decoration-[#49353D] underline-offset-8'
                      : 'text-[#242124]/75 hover:text-[#242124]'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>

        {/* Center: Editorial Brand */}
        <Link to="/" className="text-center">
          <span className="font-editorial text-2xl font-semibold tracking-tight text-[#242124] sm:text-3xl">
            PriceWise<span className="italic font-normal text-[#49353D]"> Beauty</span>
          </span>
        </Link>

        {/* Right: Search, Wishlist, Account */}
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => setSearchOpen((prev) => !prev)}
            aria-label="Search skincare & beauty products"
            className="rounded-full p-2.5 text-[#242124] transition-colors hover:bg-[#E5D7D3]/60"
          >
            <Search className="h-4 w-4" />
          </button>

          <Link
            to="/wishlist"
            aria-label={`Wishlist (${wishlist.length} saved)`}
            className="relative rounded-full p-2.5 text-[#242124] transition-colors hover:bg-[#E5D7D3]/60"
          >
            <Heart className="h-4 w-4" />
            {wishlist.length > 0 && (
              <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#49353D] px-1 text-[10px] font-semibold text-[#FFFCFA] tabular-nums">
                {wishlist.length}
              </span>
            )}
          </Link>

          {isAuthenticated ? (
            <Link
              to="/profile"
              className="inline-flex items-center gap-2 rounded-full border border-[#49353D]/20 bg-[#FFFCFA] px-3.5 py-1.5 text-xs font-medium text-[#242124] transition-colors hover:border-[#49353D]"
            >
              <User className="h-3.5 w-3.5 text-[#49353D]" />
              <span className="hidden sm:inline">{user?.name?.split(' ')[0] ?? 'Profile'}</span>
            </Link>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#49353D]/25 bg-[#FFFCFA] px-3.5 py-1.5 text-xs font-medium text-[#242124] transition-colors hover:bg-[#49353D] hover:text-[#FFFCFA]"
            >
              <User className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign In</span>
            </button>
          )}
        </div>
      </div>

      {/* Expandable Search Bar */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="overflow-hidden border-t border-[#49353D]/10 bg-[#FFFCFA]"
          >
            <form
              onSubmit={handleSearch}
              className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3.5 sm:px-6"
            >
              <Search className="h-4 w-4 shrink-0 text-[#49353D]" />
              <input
                type="search"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search serums, sunscreens, brands, or active ingredients..."
                className="w-full bg-transparent text-sm text-[#242124] placeholder:text-[#242124]/45 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-full bg-[#49353D] px-4 py-1.5 text-xs font-medium text-[#FFFCFA]"
              >
                Search
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Responsive Mobile Menu */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.24 }}
            className="overflow-hidden border-t border-[#49353D]/12 bg-[#FFFCFA] lg:hidden"
          >
            <div className="space-y-1 px-6 py-5">
              {NAV_ITEMS.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className="block rounded-xl px-3 py-2.5 text-sm font-medium text-[#242124] transition-colors hover:bg-[#E5D7D3]/50"
                >
                  {item.label}
                </Link>
              ))}
              <Link
                to="/wishlist"
                onClick={() => setMobileOpen(false)}
                className="block rounded-xl px-3 py-2.5 text-sm font-medium text-[#242124] transition-colors hover:bg-[#E5D7D3]/50"
              >
                Wishlist ({wishlist.length})
              </Link>
              <Link
                to="/profile"
                onClick={() => setMobileOpen(false)}
                className="block rounded-xl px-3 py-2.5 text-sm font-medium text-[#242124] transition-colors hover:bg-[#E5D7D3]/50"
              >
                Beauty Profile
              </Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
