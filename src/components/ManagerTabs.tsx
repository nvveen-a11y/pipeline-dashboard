import { NavLink } from 'react-router-dom';

/** The manager pages, in the public header and on top of the signed-in versions. */
export const MANAGER_TABS = [
  { to: '/commissions', label: 'Commissions' },
  { to: '/performance', label: 'Daily performance' },
  { to: '/extra-work', label: 'Total extra work' },
  { to: '/todos', label: 'To-dos' },
];

export function ManagerTabs({ className = 'mgr-tabs' }: { className?: string }) {
  return (
    <nav className={className} aria-label="Manager pages">
      {MANAGER_TABS.map((t) => (
        <NavLink key={t.to} to={t.to} className={({ isActive }) => (isActive ? 'on' : '')}>
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
