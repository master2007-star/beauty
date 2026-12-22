import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { Marquee } from './Marquee';

export function Footer() {
  return <footer className="pw-footer">
    <Marquee dark />
    <div className="footer-inner">
      <div className="footer-top">
        <div><p className="pw-eyebrow">pricewise · india</p><h2>beauty, in <em>perspective.</em></h2></div>
        <nav aria-label="Discover"><p className="pw-eyebrow">discover</p>
          <Link to="/search">search beauty</Link><Link to="/ingredients">ingredient checker</Link><Link to="/offers">offers & coupons</Link><Link to="/#categories">categories</Link><Link to="/#brands">brand index</Link>
        </nav>
        <nav aria-label="Your shelf"><p className="pw-eyebrow">your shelf</p>
          <Link to="/compare">compare products</Link><Link to="/watchlist">watchlist & alerts</Link><Link to="/routines">routine builder</Link>
        </nav>
      </div>
      <Link to="/" className="footer-mark" aria-label="PriceWise home">pricewise</Link>
      <div className="footer-bottom"><span>© {new Date().getFullYear()} PriceWise</span><span>Prices in INR. Final total at retailer checkout.</span>
        <a href="#main-content">back to top <ArrowUpRight size={14} /></a>
      </div>
    </div>
  </footer>;
}
