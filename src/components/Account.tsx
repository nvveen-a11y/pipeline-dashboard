import { FormEvent, useEffect, useRef, useState } from 'react';
import { changePassword, errorMessage, signOut } from '../data/api';
import { passwordProblem, useAccount } from '../lib/account';
import { useToast } from '../lib/toast';

/** New password + repeat. Used forced (first login / reset link) and from the account menu. */
export function PasswordForm({ onDone, onCancel, submitLabel = 'Save password' }: { onDone: () => void; onCancel?: () => void; submitLabel?: string }) {
  const [pw, setPw] = useState('');
  const [repeat, setRepeat] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { passwordDone } = useAccount();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = passwordProblem(pw, repeat);
    if (problem) {
      setErr(problem);
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await changePassword(pw);
      await passwordDone();
      onDone();
    } catch (e2) {
      setErr(errorMessage(e2));
      setBusy(false);
    }
  };
  return (
    <form className="pw-form" onSubmit={submit} noValidate>
      <label className="field">
        <span>New password</span>
        <input type={show ? 'text' : 'password'} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus aria-describedby="pw-rules" />
      </label>
      <label className="field">
        <span>Repeat the new password</span>
        <input type={show ? 'text' : 'password'} autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
      </label>
      <p id="pw-rules" className="footnote pw-rules">
        At least 10 characters, and not a "Welcome…" password.
      </p>
      <label className="pw-show">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show passwords
      </label>
      {err && (
        <div className="error-box" role="alert">
          {err}
        </div>
      )}
      <div className="pw-actions">
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  );
}

/** Full-screen step before anything else: first login with a temporary password, or a reset link. */
export function PasswordGate() {
  const { name, recovery, profile } = useAccount();
  const toast = useToast();
  const first = !!profile?.must_change_password && !recovery;
  return (
    <main className="signin pw-gate">
      <div className="card signin-card">
        <img className="signin-logo" src={`${import.meta.env.BASE_URL}logo.png`} alt="Online Essentials" />
        <h1>{first ? `Welcome ${name} — choose your own password` : 'Choose a new password'}</h1>
        <p className="pw-lead">
          {first
            ? 'You signed in with a temporary password. Pick your own before you start; you use it from now on, also in the HubSpot card.'
            : `Signed in as ${name}. Choose a new password to finish the reset.`}
        </p>
        <PasswordForm onDone={() => toast.show('Password saved')} submitLabel={first ? 'Save and continue' : 'Save password'} />
        <p className="footnote">
          <button type="button" className="link-button" onClick={() => void signOut()}>
            Sign out
          </button>
        </p>
      </div>
    </main>
  );
}

export function Dialog({ title, children, onClose, wide = false }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      if (prev && document.contains(prev)) prev.focus();
    };
  }, [onClose]);
  return (
    <div className="confirm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`confirm account-dialog${wide ? " account-dialog-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby="acct-title" ref={ref}>
        <h2 id="acct-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  return (
    <Dialog title="Change password" onClose={onClose}>
      <PasswordForm
        onCancel={onClose}
        onDone={() => {
          toast.show('Password changed');
          onClose();
        }}
      />
    </Dialog>
  );
}

export function NameDialog({ onClose }: { onClose: () => void }) {
  const { profile, setName } = useAccount();
  const toast = useToast();
  const [value, setValue] = useState(profile?.display_name ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const ok = await setName(value);
      if (!ok) {
        setErr('Your profile is not set up yet. Ask the admin to add it.');
        setBusy(false);
        return;
      }
      toast.show('Name saved: it shows on your reports and printouts');
      onClose();
    } catch (e2) {
      setErr(errorMessage(e2));
      setBusy(false);
    }
  };
  return (
    <Dialog title="Your name" onClose={onClose}>
      <form className="pw-form" onSubmit={submit}>
        <label className="field">
          <span>Name on your dashboard, reports and printouts</span>
          <input value={value} onChange={(e) => setValue(e.target.value)} autoComplete="name" autoFocus maxLength={80} placeholder="First and last name" />
        </label>
        {err && (
          <div className="error-box" role="alert">
            {err}
          </div>
        )}
        <div className="pw-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
