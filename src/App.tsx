import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Header } from './components/Header';
import { Loading } from './components/ui';
import { configError } from './data/supabase';
import { FiltersProvider } from './lib/filters';
import { SessionProvider, useSession } from './lib/session';
import { EarnedPage } from './pages/Earned';
import { CommissionsOwnerPage } from './pages/Commissions';
import { PublicReports } from './pages/PublicReports';
import { ExtraWorkOwnerPage } from './pages/ExtraWork';
import { TodosOwnerPage } from './pages/Todos';
import { PerformanceOwnerPage } from './pages/Performance';
import { CalendarPage } from './pages/Calendar';
import { BriefingPage } from './pages/Briefing';
import { CloseDayPage } from './pages/CloseDay';
import { BriefingModal } from './components/BriefingModal';
import { BriefingProvider } from './lib/briefing';
import { LiveProvider } from './lib/live';
import { ThemeProvider } from './lib/theme';
import { ImportantProvider } from './lib/important';
import { AttentionProvider } from './lib/attention';
import { GapsProvider } from './lib/gaps';
import { LeadMailsProvider } from './lib/leadMails';
import { MailsProvider } from './lib/mails';
import { ScheduleProvider } from './lib/schedule';
import { AccountProvider, useAccount } from './lib/account';
import { PasswordGate } from './components/Account';
import type { ReactNode } from 'react';
import { MailsPage } from './pages/Mails';
import { LeadDrawerByKey } from './components/LeadDrawerByKey';
import { useState } from 'react';
import { ToastProvider } from './lib/toast';
import { InsightsPage } from './pages/Insights';
import { OpportunitiesPage } from './pages/Opportunities';
import { PipelinePage } from './pages/Pipeline';
import { SettingsPage } from './pages/Settings';
import { SignInPage } from './pages/SignIn';
import { TodayPage } from './pages/Today';
import { DailyPage } from './pages/Daily';

function Shell() {
  const { session, ready } = useSession();
  const { pathname } = useLocation();
  const [noteLead, setNoteLead] = useState<{ key: string; name: string } | null>(null);
  if (!ready) {
    return (
      <main className="page">
        <Loading lines={4} label="Checking your session" />
      </main>
    );
  }
  // The commissions report is public (password-protected in the database) and shows
  // nothing else of the dashboard to someone who is not signed in.
  if (!session) return pathname === '/commissions' || pathname === '/extra-work' || pathname === '/todos' || pathname.startsWith('/performance') ? <PublicReports /> : <SignInPage />;
  return (
    // Keyed on the user so filters and caches reset when someone else signs in.
    <AccountProvider key={session.user.id} userId={session.user.id} email={session.user.email ?? ''}>
    <LiveProvider>
    <ToastProvider>
    <AccountGate>
    <FiltersProvider key={session.user.id}>
      <BriefingProvider>
      <AttentionProvider>
      <GapsProvider>
      <LeadMailsProvider>
      <MailsProvider>
      <ScheduleProvider>
      <ImportantProvider onOpenLead={(key, name) => setNoteLead({ key, name })}>
      <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>
        Skip to content
      </a>
      <Header />
      <main id="main" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<TodayPage />} />
          <Route path="/briefing" element={<BriefingPage />} />
          <Route path="/close" element={<CloseDayPage />} />
          <Route path="/pipeline" element={<PipelinePage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/mails" element={<MailsPage />} />
          <Route path="/daily" element={<DailyPage />} />
          <Route path="/daily/:day" element={<DailyPage />} />
          <Route path="/opportunities" element={<OpportunitiesPage />} />
          <Route path="/insights" element={<InsightsPage />} />
          <Route path="/earned" element={<EarnedPage />} />
          <Route path="/commissions" element={<CommissionsOwnerPage />} />
          <Route path="/performance" element={<PerformanceOwnerPage />} />
          <Route path="/performance/:day" element={<PerformanceOwnerPage />} />
          <Route path="/performance/month/:ym" element={<PerformanceOwnerPage />} />
          <Route path="/extra-work" element={<ExtraWorkOwnerPage />} />
          <Route path="/todos" element={<TodosOwnerPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <BriefingModal />
      {noteLead && <LeadDrawerByKey leadKey={noteLead.key} name={noteLead.name} onClose={() => setNoteLead(null)} />}
      </ImportantProvider>
      </ScheduleProvider>
      </MailsProvider>
      </LeadMailsProvider>
      </GapsProvider>
      </AttentionProvider>
      </BriefingProvider>
    </FiltersProvider>
    </AccountGate>
    </ToastProvider>
    </LiveProvider>
    </AccountProvider>
  );
}

/** Nothing of the dashboard until the person has their own password (first login or reset link). */
function AccountGate({ children }: { children: ReactNode }) {
  const { loaded, needsPassword } = useAccount();
  if (!loaded) {
    return (
      <main className="page">
        <Loading lines={4} label="Checking your account" />
      </main>
    );
  }
  if (needsPassword) return <PasswordGate />;
  return <>{children}</>;
}

export default function App() {
  return (
    <ThemeProvider>
      <AppInner />
    </ThemeProvider>
  );
}

function AppInner() {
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
