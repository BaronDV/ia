import { useCallback, useEffect, useState } from 'react';
import { request } from './api';
import { isInstalled, isIOS } from './device';
import { navigate } from './router';

export type ReminderState =
  | 'checking'
  /** An iPhone needs the app on its Home Screen first. */
  | 'install'
  | 'unsupported'
  /** Refused earlier. Only the phone's own settings can change that. */
  | 'blocked'
  | 'off'
  | 'on';

const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function current(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

async function check(): Promise<ReminderState> {
  if (isIOS && !isInstalled) return 'install';
  if (!supported) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && (await current()) ? 'on' : 'off';
}

const toBytes = (key: string) =>
  Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));

async function subscribe(): Promise<void> {
  const registration = await navigator.serviceWorker.ready;
  const { key } = await request<{ key: string }>('GET', '/push/key');
  const wanted = toBytes(key);
  let subscription = await registration.pushManager.getSubscription();
  // A subscription made for another server key can never be delivered to.
  const made = subscription?.options.applicationServerKey;
  if (made && String(new Uint8Array(made)) !== String(wanted)) {
    await subscription!.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
  await request('PUT', '/push/subscription', subscription.toJSON());
}

const changed = new EventTarget();

/** Must be called straight from a tap, or iPhones won't show the question. */
export async function turnOn(): Promise<ReminderState> {
  if ((await Notification.requestPermission()) === 'granted') await subscribe();
  changed.dispatchEvent(new Event('change'));
  return check();
}

export async function turnOff(): Promise<void> {
  const subscription = supported ? await current() : null;
  if (subscription) {
    await request('DELETE', '/push/subscription', { endpoint: subscription.endpoint }).catch(() => {});
    // Unsubscribing alone is enough to stop reminders, even when offline.
    await subscription.unsubscribe();
  }
  changed.dispatchEvent(new Event('change'));
}

export function useReminders(): ReminderState {
  const [state, setState] = useState<ReminderState>('checking');
  const refresh = useCallback(() => void check().then(setState, () => setState('unsupported')), []);
  useEffect(() => {
    refresh();
    changed.addEventListener('change', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      changed.removeEventListener('change', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refresh]);
  return state;
}

let renewed = false;

/** Phones replace their push address now and then, so confirm it on each launch. */
export async function renew(): Promise<void> {
  if (renewed) return;
  renewed = true;
  try {
    if ((await check()) === 'on') await subscribe();
  } catch {
    renewed = false;
  }
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent<{ open?: string }>) => {
    if (typeof event.data?.open === 'string') navigate(event.data.open);
  });
}
