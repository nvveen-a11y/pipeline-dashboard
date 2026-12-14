import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { errorMessage, fetchCommissionReport } from '../data/api';
import type { CommissionReport, CommissionReportError } from '../data/types';
import { Loading } from '../components/ui';
import { ERROR_TEXT, PasswordForm, Report, ss, TourLink, useNoIndex } from './Commissions';
import { PerformanceView } from './Performance';

/**
 * Public, password-protected reports for the manager: Commissions and Daily performance
 * behind one gate. The password is checked by the database on every call; after a correct
 * one it is kept in sessionStorage for this tab (closing the tab forgets it), so switching
 * between the two pages does not ask again. Lock forgets it straight away.
 */
interface Gate {
  password: string;
  /** A page got its report: the password is right. */
  ok: (title: string) => void;
  /** A page got an error back: forget the password and show the gate with the message. */
  fail: (code: CommissionReportError) => void;
}
const GateCtx = createContext<Gate>({ password: '', ok: () => undefined, fail: () => undefined });
export const useShareGate = () => useContext(GateCtx);

export function PublicReports() {
  useNoIndex();
  const [password, setPassword] = useState<string | null>(() => ss.get());
  const [confirmed, setConfirmed] = useState(false);
  const [title, setTitle] = useState('Private report');
  const [error, setError] = useState<string | null>(null);

  // The public pages open in the light theme unless this browser chose another one.
  useEffect(() => {
    let chosen: string | null = null;
    try {
      chosen = localStorage.getItem('dash.theme');
    } catch {
      /* storage blocked */
    }
    if (!chosen && !/[?&]theme=/.test(location.href)) {
      document.documentElement.dataset.theme = 'light';
      document.documentElement.dataset.fx = 'off';
    }
  }, []);

  const ok = useCallback((t: string) => {
    setPassword((pw) => {
      if (pw) ss.set(pw);
      return pw;
    });
    setTitle(t);
    setConfirmed(true);
    setError(null);
  }, []);
  const fail = useCallback((code: CommissionReportError) => {
    ss.clear();
    setPassword(null);
    setConfirmed(false);
    setError(ERROR_TEXT[code]);
  }, []);
  const lock = () => {
    ss.clear();
    setPassword(null);
    setConfirmed(false);
    setError(null);
  };

  if (!password) {
    return (
      <div className="cm-page cm-gate-page">
        <main id="main" className="cm-gate">
          <PasswordForm
            title={title}
            busy={false}
            error={error}
            onSubmit={(pw) => {
              setError(null);
              setPassword(pw);
            }}
          />
          <div className="cm-gate-tour">
            <p>See how the platform behind these numbers works.</p>
            <TourLink />
          </div>
        </main>
      </div>
    );
  }

  return (
    <GateCtx.Provider value={{ password, ok, fail }}>
      <div className="cm-page pub-page">
        {confirmed && (
          <header className="pub-head no-print">
            <span className="pub-title">{title}</span>
            <nav className="pub-tabs" aria-label="Reports">
              <NavLink to="/commissions" className={({ isActive }) => (isActive ? 'on' : '')}>
                Commissions
              </NavLink>
              <NavLink to="/performance" className={({ isActive }) => (isActive ? 'on' : '')}>
                Daily performance
              </NavLink>
            </nav>
            <button type="button" className="pbtn pbtn-ghost pbtn-small pub-lock" onClick={lock}>
              <span aria-hidden="true">🔒 </span>Lock
            </button>
          </header>
        )}
        <main id="main" className="cm-wrap" tabIndex={-1}>
          <Routes>
            <Route path="/commissions" element={<SharedCommissions />} />
            <Route path="/performance" element={<SharedPerformance />} />
            <Route path="/performance/:day" element={<SharedPerformance />} />
            <Route path="/performance/month/:ym" element={<SharedPerformance />} />
            <Route path="*" element={<Navigate to="/performance" replace />} />
          </Routes>
        </main>
      </div>
    </GateCtx.Provider>
  );
}

function SharedCommissions() {
  const { password, ok, fail } = useShareGate();
  const [report, setReport] = useState<CommissionReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetchCommissionReport(password).then(
      (r) => {
        if (!alive) return;
        if ('error' in r) fail(r.error);
        else {
          ok(r.report.title);
          setReport(r.report);
        }
      },
      (e) => alive && setErr(errorMessage(e)),
    );
    return () => {
      alive = false;
    };
  }, [password, ok, fail]);
  if (err) return <div className="error-box" role="alert">{err}</div>;
  return report ? <Report report={report} /> : <Loading lines={6} label="Opening the report" />;
}

function SharedPerformance() {
  const { password, ok, fail } = useShareGate();
  return <PerformanceView password={password} onTitle={ok} onDenied={fail} />;
}
