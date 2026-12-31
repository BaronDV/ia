import { useState, type FormEvent } from 'react';
import type { AppState } from '../../shared/types';
import { messageOf, request } from '../api';
import { DataSettings } from '../components/DataSettings';
import { InstallSteps } from '../components/InstallGuide';
import { ReminderSettings } from '../components/ReminderSettings';
import { CategoryMark, Header, Link, Sheet } from '../components/ui';
import { isInstalled, isIOS } from '../device';
import { turnOff } from '../notifications';
import { addPasskey, passkeysSupported, wasCancelled } from '../passkeys';
import { navigate } from '../router';
import { change, forget, showToast, sync, useStore } from '../store';
import { RecoveryCode } from './Welcome';

export function Settings({ data }: { data: AppState }) {
  const archived = data.resolutions.filter((r) => r.archived);
  return (
    <>
      <Header title="Settings" />
      {isIOS && !isInstalled && (
        <section className="card">
          <h2>Add to your Home Screen</h2>
          <p>Reminders only work on iPhone when the app is on your Home Screen.</p>
          <InstallSteps />
        </section>
      )}
      <ReminderSettings reviewTime={data.me.reviewTime} />
      <Profile name={data.me.name} timeZone={data.me.timeZone} />
      <SignIn passkeys={data.me.passkeys} />
      {archived.length > 0 && (
        <section className="card">
          <h2>Archived</h2>
          <ul className="entries">
            {archived.map((r) => (
              <li key={r.id}><Link to={`/r/${r.id}`}><CategoryMark category={r.category} /><span>{r.title}</span></Link></li>
            ))}
          </ul>
        </section>
      )}
      <DataSettings data={data} />
      <SignOut />
    </>
  );
}

function Profile({ name, timeZone }: { name: string; timeZone: string }) {
  const [value, setValue] = useState(name);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await change('PATCH', '/me', { name: value });
      showToast({ text: 'Name saved' });
    } catch (error) {
      showToast({ text: messageOf(error) });
    }
  };
  return (
    <form className="card form" onSubmit={submit}>
      <h2>You</h2>
      <div className="field-row end">
        <label className="field">
          <span>Name</span>
          <input required maxLength={40} value={value} onChange={(e) => setValue(e.target.value)} />
        </label>
        <button type="submit" disabled={value.trim() === name}>Save</button>
      </div>
      <small>Days follow your phone's time zone, now {timeZone.replaceAll('_', ' ')}.</small>
    </form>
  );
}

function SignIn({ passkeys }: { passkeys: number }) {
  const [code, setCode] = useState<string | null>(null);
  const add = async () => {
    try {
      await addPasskey();
      await sync();
      showToast({ text: 'Face ID is ready on this device' });
    } catch (error) {
      if (error instanceof Error && error.name === 'InvalidStateError') showToast({ text: 'This device already has a passkey' });
      else if (!wasCancelled(error)) showToast({ text: messageOf(error) });
    }
  };
  const renew = async () => {
    try {
      setCode((await request<{ recoveryCode: string }>('POST', '/auth/recovery-code', {})).recoveryCode);
    } catch (error) {
      showToast({ text: messageOf(error) });
    }
  };
  return (
    <section className="card">
      <h2>Signing in</h2>
      <p>{passkeys === 0 ? 'Face ID is not set up yet.' : passkeys === 1 ? '1 passkey saved.' : `${passkeys} passkeys saved.`}</p>
      <div className="actions">
        {passkeysSupported && <button type="button" onClick={() => void add()}>{passkeys ? 'Add another device' : 'Set up Face ID'}</button>}
        <button type="button" onClick={() => void renew()}>New recovery code</button>
      </div>
      <small>A new recovery code replaces the old one.</small>
      {code && (
        <Sheet title="Your new code" onClose={() => {}}>
          <RecoveryCode code={code} onDone={() => setCode(null)} />
        </Sheet>
      )}
    </section>
  );
}

function SignOut() {
  const { waiting } = useStore();
  const [asking, setAsking] = useState(false);
  const signOut = async () => {
    try {
      // A signed-out phone must not keep showing someone's reminders.
      await turnOff();
      await request('POST', '/auth/logout', {});
      navigate('/', { replace: true });
      forget();
    } catch (error) {
      showToast({ text: messageOf(error) });
    }
  };
  return (
    <>
      <button type="button" onClick={() => (waiting ? setAsking(true) : void signOut())}>Sign out</button>
      {asking && (
        <Sheet title="Sign out and lose changes?" onClose={() => setAsking(false)}>
          <p>{waiting === 1 ? '1 change has' : `${waiting} changes have`} not synced yet and will be lost.</p>
          <div className="actions">
            <button type="button" className="danger" onClick={() => void signOut()}>Sign out anyway</button>
            <button type="button" onClick={() => setAsking(false)}>Stay signed in</button>
          </div>
        </Sheet>
      )}
    </>
  );
}
