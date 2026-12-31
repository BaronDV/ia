import { useState } from 'react';
import { messageOf, request } from '../api';
import { turnOff, turnOn, useReminders } from '../notifications';
import { change, showToast } from '../store';
import { TimeSelect } from './ReminderFields';

export function ReminderSettings({ reviewTime }: { reviewTime: string | null }) {
  const state = useReminders();
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      showToast({ text: messageOf(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <h2>Reminders</h2>
      {state === 'install' && <p>Add the app to your Home Screen first, then turn reminders on there.</p>}
      {state === 'unsupported' && <p>This browser can't receive reminders. Try the app on your phone.</p>}
      {state === 'blocked' && (
        <p>Notifications are blocked for On Pace. Allow them in your phone's settings, under Notifications, then come back.</p>
      )}
      {(state === 'on' || state === 'off') && (
        <label className="switch">
          <span>Reminders on this device</span>
          <input
            type="checkbox" role="switch" checked={state === 'on'} disabled={busy}
            onChange={() => void run(state === 'on' ? turnOff : turnOn)}
          />
        </label>
      )}
      {state === 'on' && (
        <>
          <div className="actions">
            <button
              type="button" disabled={busy}
              onClick={() => void run(async () => {
                await request('POST', '/push/test', {});
                showToast({ text: 'Sent. It should arrive in a few seconds.' });
              })}
            >
              Send a test reminder
            </button>
          </div>
          <TimeSelect
            label="Sunday review"
            value={reviewTime}
            onChange={(time) => void run(() => change('PATCH', '/me', { reviewTime: time }))}
          />
          <small>Each resolution has its own reminder time. Change it with Edit.</small>
        </>
      )}
    </section>
  );
}

/** Reminder times do nothing until notifications are on, so say so on Today. */
export function ReminderPrompt() {
  const state = useReminders();
  const [hidden, setHidden] = useState(() => localStorage.getItem('on-pace-no-reminders') === '1');
  if (state !== 'off' || hidden) return null;
  return (
    <section className="card">
      <h2>Turn on reminders?</h2>
      <p>You'll get one at the times you chose, and only if you haven't logged yet.</p>
      <div className="actions">
        <button
          type="button" className="primary"
          onClick={() => void turnOn().then(
            (next) => next === 'on' && showToast({ text: 'Reminders are on' }),
            (error: unknown) => showToast({ text: messageOf(error) }),
          )}
        >
          Turn on
        </button>
        <button
          type="button"
          onClick={() => {
            localStorage.setItem('on-pace-no-reminders', '1');
            setHidden(true);
          }}
        >
          No thanks
        </button>
      </div>
    </section>
  );
}
