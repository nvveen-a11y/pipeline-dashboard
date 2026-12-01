import { NavLink } from 'react-router-dom';
import { signOut } from '../data/api';
import { useFilters } from '../lib/filters';
import { useSession } from '../lib/session';
import { PERIODS } from '../lib/time';
import { NO_BRAND } from '../data/types';

const NAV = [
  { to: '/', label: 'Today', end: true },
  { to: '/pipeline', label: 'Pipeline' },
  { to: '/opportunities', label: 'Opportunities' },
  { to: '/insights', label: 'Insights' },
  { to: '/earned', label: 'Earned' },
  { to: '/settings', label: 'Settings' },
];

export function Header() {
  const { brand, setBrand, brands, period, setPeriod } = useFilters();
  const { session } = useSession();

  return (
    <header className="app-header">
      <div className="header-row">
        <div className="brand-mark">
          <img src={`${import.meta.env.BASE_URL}logo.png`} alt="Online Essentials" />
        </div>
        <nav className="main-nav" aria-label="Main">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'active' : '')}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="header-user">
          <span className="header-email" title={session?.user.email ?? ''}>
            {session?.user.email}
          </span>
          <button type="button" className="btn btn-on-dark btn-small" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </div>
      <div className="header-row header-filters">
        <label className="field-inline">
          <span>Brand</span>
          <select value={brand ?? ''} onChange={(e) => setBrand(e.target.value || null)}>
            <option value="">All</option>
            {brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
            <option value={NO_BRAND}>No brand</option>
          </select>
        </label>
        <div className="segmented" role="radiogroup" aria-label="Period">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              role="radio"
              aria-checked={period === p.key}
              className={period === p.key ? 'on' : ''}
              onClick={() => setPeriod(p.key)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}
