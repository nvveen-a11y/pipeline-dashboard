import { ThemeSwitcher } from '../lib/theme';
import { useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { signOut } from '../data/api';
import { useFilters } from '../lib/filters';
import { PERIODS } from '../lib/time';
import { NO_BRAND } from '../data/types';
import { openAgendaCount, useBriefing } from '../lib/briefing';
import { useLive } from '../lib/live';
import { fmtTime } from '../lib/format';
import { useMails } from '../lib/mails';
import { useAccount } from '../lib/account';
import { ChangePasswordDialog, NameDialog } from './Account';
import { tourUrl } from '../lib/profile';

const NAV = [
  { to: '/briefing', label: 'Briefing' },
  { to: '/', label: 'Today', end: true },
  { to: '/pipeline', label: 'Pipeline' },
  { to: '/calendar', label: 'Calendar' },
  { to: '/mails', label: 'Mails' },
  { to: '/daily', label: 'Daily performance' },
  { to: '/opportunities', label: 'Opportunities' },
  { to: '/insights', label: 'Insights' },
  { to: '/earned', label: 'Earned' },
  { to: '/commissions', label: 'Commissions' },
  { to: '/extra-work', label: 'Extra work' },
  { to: '/todos', label: 'To-dos' },
  { to: '/settings', label: 'Settings' },
];

function UserMenu() {
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<'password' | 'name' | null>(null);
  const { name, email, profile } = useAccount();
  const { openModal } = useBriefing();
  const navigate = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const go = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div className="user-menu" ref={ref}>
      <button type="button" className="btn btn-on-dark btn-small user-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="header-email">{name}</span> <span aria-hidden="true">▾</span>
        <span className="sr-only"> (account menu)</span>
      </button>
      {dialog === 'password' && <ChangePasswordDialog onClose={() => setDialog(null)} />}
      {dialog === 'name' && <NameDialog onClose={() => setDialog(null)} />}
      {open && (
        <div className="menu user-menu-list" role="menu">
          <div className="user-menu-who" role="presentation">
            <strong>{profile?.display_name?.trim() || 'No name set'}</strong>
            <span>{email}</span>
          </div>
          <button type="button" role="menuitem" onClick={go(() => setDialog('password'))}>
            Change password
          </button>
          <button type="button" role="menuitem" onClick={go(() => setDialog('name'))}>
            Your name
          </button>
          <div className="menu-sep" role="separator" />
          <button type="button" role="menuitem" onClick={go(() => openModal(1))}>
            Restart briefing
          </button>
          <button type="button" role="menuitem" onClick={go(() => openModal(2))}>
            Set today's goals
          </button>
          <button type="button" role="menuitem" onClick={go(() => navigate('/settings'))}>
            Settings
          </button>
          <button type="button" role="menuitem" onClick={go(() => window.location.assign(tourUrl(profile?.display_name)))}>
            Tour
          </button>
          <button type="button" role="menuitem" onClick={go(() => void signOut())}>
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export function Header() {
  const { brand, setBrand, brands, period, setPeriod } = useFilters();
  const { data: briefing } = useBriefing();
  const openItems = openAgendaCount(briefing);
  const mailCount = useMails().list.length;
  const { lastRefresh, failing, refreshNow } = useLive();

  return (
    <header className="app-header no-print">
      <div className="header-row">
        <div className="brand-mark">
          <img src={`${import.meta.env.BASE_URL}logo.png`} alt="Online Essentials" />
        </div>
        <nav className="main-nav" aria-label="Main">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'active' : '')}>
              {n.label}
              {n.to === '/mails' && mailCount > 0 && (
                <span className="nav-badge mail-badge" title={`${mailCount} ${mailCount === 1 ? 'mail' : 'mails'} to send`}>
                  {mailCount}
                  <span className="sr-only"> to send</span>
                </span>
              )}
              {n.to === '/briefing' && openItems > 0 && (
                <span className="nav-dot" title={`${openItems} open on today's agenda`}>
                  <span className="sr-only"> ({openItems} open on today's agenda)</span>
                </span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="header-user">
          <button
            type="button"
            className={`live-status ${failing ? 'is-failing' : ''}`}
            onClick={refreshNow}
            title={failing ? 'Could not reach Supabase: retrying every minute. Click to try now.' : 'Updates every minute. Click to refresh now.'}
          >
            <span className="live-dot" aria-hidden="true" />
            {failing ? 'Offline · retrying' : `Updated ${fmtTime(lastRefresh.toISOString())}`}
            <span aria-hidden="true">↻</span>
            <span className="sr-only"> (refresh now)</span>
          </button>
          <ThemeSwitcher />
          <UserMenu />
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
