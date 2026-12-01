import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Header } from './components/Header';
import { Loading } from './components/ui';
import { configError } from './data/supabase';
import { FiltersProvider } from './lib/filters';
import { SessionProvider, useSession } from './lib/session';
import { EarnedPage } from './pages/Earned';
import { InsightsPage } from './pages/Insights';
import { OpportunitiesPage } from './pages/Opportunities';
import { PipelinePage } from './pages/Pipeline';
import { SettingsPage } from './pages/Settings';
import { SignInPage } from './pages/SignIn';
import { TodayPage } from './pages/Today';

function Shell() {
  const { session, ready } = useSession();
  if (!ready) {
    return (
      <main className="page">
        <Loading lines={4} label="Checking your session" />
      </main>
    );
  }
  if (!session) return <SignInPage />;
  return (
    // Keyed on the user so filters and caches reset when someone else signs in.
    <FiltersProvider key={session.user.id}>
      <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>
        Skip to content
      </a>
      <Header />
      <main id="main" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<TodayPage />} />
          <Route path="/pipeline" element={<PipelinePage />} />
          <Route path="/opportunities" element={<OpportunitiesPage />} />
          <Route path="/insights" element={<InsightsPage />} />
          <Route path="/earned" element={<EarnedPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </FiltersProvider>
  );
}

export default function App() {
  if (configError) {
    return (
      <main className="signin">
        <div className="card signin-card">
          <h1>Setup needed</h1>
          <div className="error-box" role="alert">
            {configError}
          </div>
        </div>
      </main>
    );
  }
  return (
    <SessionProvider>
      <HashRouter>
        <Shell />
      </HashRouter>
    </SessionProvider>
  );
}
