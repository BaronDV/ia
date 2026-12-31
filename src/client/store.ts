import { useSyncExternalStore } from 'react';
import type { AppState, Entry } from '../shared/types';
import { OfflineError, request, RequestError } from './api';
import { applyOps, type Op } from './outbox';

/**
 * Logging works without a connection. Each change goes into an outbox that is
 * saved on the phone, shows on screen straight away, and is sent in order.
 */
interface Saved {
  state: AppState | null;
  outbox: Op[];
}

export interface Toast {
  text: string;
  undo?: () => void;
}

export interface Snapshot {
  phase: 'loading' | 'signed-out' | 'unreachable' | 'ready';
  data: AppState | null;
  waiting: number;
  toast: Toast | null;
}

const KEY = 'on-pace';

function load(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    if (saved && Array.isArray(saved.outbox)) return saved;
  } catch {
    // Unreadable data is the same as none. The server has the real copy.
  }
  return { state: null, outbox: [] };
}

let saved = load();
let snapshot: Snapshot = {
  phase: saved.state ? 'ready' : 'loading',
  data: null,
  waiting: 0,
  toast: null,
};
const listeners = new Set<() => void>();

function publish(changes: Partial<Snapshot> = {}): void {
  snapshot = {
    ...snapshot,
    ...changes,
    data: saved.state && applyOps(saved.state, saved.outbox),
    waiting: saved.outbox.length,
  };
  for (const listener of listeners) listener();
}

function save(changes: Partial<Saved>): void {
  saved = { ...saved, ...changes };
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // Storage is full or blocked. The app still works until it is closed.
  }
  publish();
}

publish();

export const useStore = (): Snapshot =>
  useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => snapshot);

// Notices -------------------------------------------------------------------

let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function showToast(toast: Toast): void {
  clearTimeout(toastTimer);
  publish({ toast });
  toastTimer = setTimeout(hideToast, toast.undo ? 7000 : 4500);
}

export function hideToast(): void {
  clearTimeout(toastTimer);
  publish({ toast: null });
}

// Syncing -------------------------------------------------------------------

let sending: Promise<void> | null = null;
/** Goes up with every change sent, to spot a refresh that is already stale. */
let sent = 0;

async function sendAll(): Promise<void> {
  while (saved.outbox.length) {
    const op = saved.outbox[0]!;
    try {
      if (op.type === 'put') await request('PUT', `/entries/${op.entry.id}`, op.entry);
      else await request('DELETE', `/entries/${op.id}`);
    } catch (error) {
      const refused = error instanceof RequestError && error.status >= 400 && error.status < 500;
      // Signed out, offline, or a server problem: keep it and try again later.
      if (!refused || error.status === 401 || error.status === 429) throw error;
      showToast({ text: `An entry couldn't be saved. ${error.message}` });
      save({ outbox: saved.outbox.slice(1) });
      continue;
    }
    sent++;
    save({ state: saved.state && applyOps(saved.state, [op]), outbox: saved.outbox.slice(1) });
  }
}

const send = (): Promise<void> => (sending ??= sendAll().finally(() => (sending = null)));

const FIRST_RETRY = 3000;
const LAST_RETRY = 60_000;
let retryDelay = FIRST_RETRY;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Browsers don't always announce that the connection is back, so waiting
 * changes are also retried on a timer that slows down.
 */
function retryLater(): void {
  if (!saved.outbox.length) return;
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => void sync(), retryDelay);
  retryDelay = Math.min(retryDelay * 2, LAST_RETRY);
}

/** Sends anything waiting, then gets the latest from the server. */
export async function sync(): Promise<void> {
  clearTimeout(retryTimer);
  try {
    await send();
    for (;;) {
      const before = sent;
      const state = await request<AppState>('GET', '/state');
      if (sent !== before) continue;
      // Someone else signed in on this phone: their account, not these entries.
      const outbox = saved.state && saved.state.me.id !== state.me.id ? [] : saved.outbox;
      save({ state, outbox });
      publish({ phase: 'ready' });
      break;
    }
    retryDelay = FIRST_RETRY;
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timeZone && saved.state && saved.state.me.timeZone !== timeZone) {
      await request('PATCH', '/me', { timeZone });
      save({ state: { ...saved.state, me: { ...saved.state.me, timeZone } } });
    }
  } catch (error) {
    if (error instanceof RequestError && error.status === 401) return publish({ phase: 'signed-out' });
    if (!saved.state) publish({ phase: 'unreachable' });
    else if (!(error instanceof OfflineError)) console.error(error);
    retryLater();
  }
}

/** Makes a change that needs a connection, then refreshes. */
export async function change<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  try {
    const result = await request<T>(method, path, body);
    sent++;
    await sync();
    return result;
  } catch (error) {
    if (error instanceof RequestError && error.status === 401) publish({ phase: 'signed-out' });
    throw error;
  }
}

function queue(op: Op): void {
  save({ outbox: [...saved.outbox, op] });
  void send().catch((error: unknown) => {
    if (error instanceof RequestError && error.status === 401) publish({ phase: 'signed-out' });
    else retryLater();
  });
}

export function putEntry(entry: Entry): void {
  queue({ type: 'put', entry });
}

export function removeEntries(entries: Entry[]): void {
  for (const entry of entries) queue({ type: 'delete', id: entry.id });
}

/** Forgets everything on this phone. */
export function forget(): void {
  saved = { state: null, outbox: [] };
  localStorage.removeItem(KEY);
  publish({ phase: 'signed-out' });
}

export function start(): void {
  void sync();
  addEventListener('online', () => void sync());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && snapshot.phase !== 'signed-out') void sync();
  });
}
