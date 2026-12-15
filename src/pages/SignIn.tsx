import { FormEvent, useState } from 'react';
import { errorMessage, sendPasswordReset, signIn } from '../data/api';
import { authHash } from '../data/supabase';

/** Email + password. Accounts are made by the admin, so there is no sign-up; "Forgot password?" mails a reset link. */
export function SignInPage() {
  const [mode, setMode] = useState<'signin' | 'forgot' | 'sent'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(() =>
    authHash.error ? (/expired|invalid/i.test(authHash.error) ? 'This reset link has expired or was already used. Ask for a new one below.' : authHash.error) : null,
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (mode === 'forgot') {
        await sendPasswordReset(email);
        setMode('sent');
        setBusy(false);
      } else {
        await signIn(email.trim(), password);
      }
    } catch (e2) {
      setErr(errorMessage(e2));
      setBusy(false);
    }
  };

  const switchTo = (m: 'signin' | 'forgot') => {
    setMode(m);
    setErr(null);
  };

  return (
    <main className="signin">
      <form className="card signin-card" onSubmit={submit} noValidate={mode === 'sent'}>
        <img className="signin-logo" src={`${import.meta.env.BASE_URL}logo.png`} alt="Online Essentials" />
        <h1>{mode === 'signin' ? 'Sign in to your pipeline' : 'Reset your password'}</h1>
        {mode === 'sent' ? (
          <div className="signin-sent" role="status">
            <p>
              If <strong>{email.trim()}</strong> has an account, a link to choose a new password is on its way. Open it on this device; it works once.
            </p>
            <button type="button" className="btn btn-block" onClick={() => switchTo('signin')}>
              Back to sign in
            </button>
          </div>
        ) : (
          <>
            {mode === 'forgot' && <p className="signin-lead">Enter your work email. We send you a link to choose a new password.</p>}
            <label className="field">
              <span>Email</span>
              <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
            </label>
            {mode === 'signin' && (
              <label className="field">
                <span>Password</span>
                <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
            )}
            {err && (
              <div className="error-box" role="alert">
                {err}
              </div>
            )}
            <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
              {mode === 'signin' ? (busy ? 'Signing in…' : 'Sign in') : busy ? 'Sending…' : 'Send reset link'}
            </button>
            <p className="signin-switch">
              {mode === 'signin' ? (
                <button type="button" className="link-button" onClick={() => switchTo('forgot')}>
                  Forgot password?
                </button>
              ) : (
                <button type="button" className="link-button" onClick={() => switchTo('signin')}>
                  Back to sign in
                </button>
              )}
            </p>
          </>
        )}
        <p className="footnote">Accounts are created by your administrator.</p>
      </form>
    </main>
  );
}
