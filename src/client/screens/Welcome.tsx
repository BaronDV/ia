import { useEffect, useState, type FormEvent } from 'react';
import { messageOf, request } from '../api';
import { InstallSteps } from '../components/InstallGuide';
import { FormError, Icon } from '../components/ui';
import { copy, isInstalled, isIOS } from '../device';
import { addPasskey, passkeysSupported, signInWithPasskey, wasCancelled } from '../passkeys';
import { sync } from '../store';

type View = 'install' | 'choose' | 'signup' | 'recover';

export function Welcome({ invite, onCreated }: { invite?: string; onCreated: (recoveryCode: string) => void }) {
  // An installed iPhone app doesn't share its sign-in with Safari, so it is
  // simplest to install first and do everything there.
  const [view, setView] = useState<View>(isIOS && !isInstalled ? 'install' : invite ? 'signup' : 'choose');
  const [status, setStatus] = useState<{ first: boolean; setupReady: boolean } | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState(invite ?? '');
  const [recovery, setRecovery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    request<{ first: boolean; setupReady: boolean }>('GET', '/auth/status').then(
      (result) => {
        setStatus(result);
        if (result.first) setView((current) => (current === 'choose' ? 'signup' : current));
      },
      () => {},
    );
  }, []);

  const show = (next: View) => {
    setError(null);
    setView(next);
  };

  const run = (action: () => Promise<void>) => async (event?: FormEvent) => {
    event?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      if (!wasCancelled(e)) setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const signUp = run(async () => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const result = await request<{ recoveryCode: string }>('POST', '/auth/signup', { name, code, timeZone });
    onCreated(result.recoveryCode);
    await sync();
  });
  const passkey = run(async () => {
    await signInWithPasskey();
    await sync();
  });
  const recover = run(async () => {
    await request('POST', '/auth/recover', { code: recovery });
    await sync();
  });

  return (
    <main className="welcome">
      <img src="/icon.svg" alt="" width="72" height="72" />
      <h1>On Pace</h1>
      <p className="lead">Keep your resolutions, one day at a time.</p>

      {view === 'install' && (
        <section className="card">
          <h2>Add it to your Home Screen first</h2>
          <p>Reminders only work on iPhone when the app is on your Home Screen.</p>
          <InstallSteps code={invite} />
          <button type="button" className="quiet" onClick={() => show(invite ? 'signup' : status?.first ? 'signup' : 'choose')}>
            Continue in Safari instead
          </button>
        </section>
      )}

      {view === 'choose' && (
        <section className="stack">
          {passkeysSupported && (
            <button type="button" className="primary" disabled={busy} onClick={() => void passkey()}>
              Sign in with Face ID or passkey
            </button>
          )}
          <button type="button" onClick={() => show('recover')}>Use a recovery code</button>
          <button type="button" onClick={() => show('signup')}>I have an invite code</button>
          <FormError message={error} />
        </section>
      )}

      {view === 'signup' && (
        <form className="card form" onSubmit={signUp}>
          <h2>{status?.first ? 'Create the first account' : 'Create your account'}</h2>
          {status?.first && !status.setupReady && (
            <p className="notice">
              Add a secret named <strong>SETUP_CODE</strong> to this Worker in Cloudflare first. It needs at least 12 characters.
            </p>
          )}
          <label className="field">
            <span>Your name</span>
            <input required maxLength={40} autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span>{status?.first ? 'Setup code' : 'Invite code'}</span>
            <input
              required autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              value={code} onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <FormError message={error} />
          <button type="submit" className="primary" disabled={busy}>Create account</button>
          {!status?.first && (
            <button type="button" className="quiet" onClick={() => show('choose')}>I already have an account</button>
          )}
        </form>
      )}

      {view === 'recover' && (
        <form className="card form" onSubmit={recover}>
          <h2>Use your recovery code</h2>
          <label className="field">
            <span>Recovery code</span>
            <input
              required autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
              placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" value={recovery} onChange={(e) => setRecovery(e.target.value)}
            />
          </label>
          <FormError message={error} />
          <button type="submit" className="primary" disabled={busy}>Sign in</button>
          <button type="button" className="quiet" onClick={() => show('choose')}>Back</button>
        </form>
      )}
    </main>
  );
}

/** Shown once, straight after an account or a new recovery code is created. */
export function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="card">
      <h2>Save your recovery code</h2>
      <p>This is the way back in if Face ID isn't available. It won't be shown again, so keep it in your notes or password manager.</p>
      <p className="code big">{code}</p>
      <div className="actions">
        <button type="button" onClick={async () => setCopied(await copy(code))}>
          {copied ? <><Icon name="check" size={18} /> Copied</> : 'Copy code'}
        </button>
        <button type="button" className="primary" onClick={onDone}>I've saved it</button>
      </div>
    </section>
  );
}

export function FinishSignup({ code, onDone }: { code: string; onDone: () => void }) {
  const [savedCode, setSavedCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      await addPasskey();
      await sync();
      onDone();
    } catch (e) {
      setError(wasCancelled(e) ? null : messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="welcome">
      <h1>You're in</h1>
      {!savedCode ? (
        <RecoveryCode code={code} onDone={() => (passkeysSupported ? setSavedCode(true) : onDone())} />
      ) : (
        <section className="card">
          <h2>Sign in with Face ID next time</h2>
          <p>This saves a passkey, so you won't need the recovery code day to day.</p>
          <FormError message={error} />
          <div className="actions">
            <button type="button" className="primary" disabled={busy} onClick={() => void add()}>Set up Face ID</button>
            <button type="button" onClick={onDone}>Not now</button>
          </div>
        </section>
      )}
    </main>
  );
}
