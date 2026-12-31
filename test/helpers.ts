import { exports, env } from 'cloudflare:workers';
import { hash, normalizeCode, randomToken } from '../src/worker/crypto';
import { ensureSchema } from '../src/worker/schema';

export const ORIGIN = 'https://on-pace.test';
export const SETUP_CODE = 'test-setup-code-123';

export interface Reply<T = any> {
  status: number;
  body: T;
  cookie: string | null;
}

/** Calls the API as a browser on our own site would. */
export async function api<T = any>(
  method: string,
  path: string,
  options: { as?: string; body?: unknown; origin?: string | null } = {},
): Promise<Reply<T>> {
  const headers = new Headers();
  const origin = options.origin === undefined ? ORIGIN : options.origin;
  if (origin) headers.set('origin', origin);
  if (options.as) headers.set('cookie', `__Host-session=${options.as}`);
  const response = await (exports as any).default.fetch(`${ORIGIN}/api${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const cookie = /__Host-session=([^;]+)/.exec(response.headers.get('set-cookie') ?? '')?.[1] ?? null;
  return { status: response.status, body: await response.json(), cookie };
}

/** Adds a person straight to the database and returns their session. */
export async function person(name: string, timeZone = 'UTC'): Promise<{ id: string; session: string }> {
  await ensureSchema(env.DB);
  const id = crypto.randomUUID();
  const session = randomToken();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id, name, time_zone, recovery_hash, created_at) VALUES (?, ?, ?, ?, 0)').bind(
      id, name, timeZone, await hash(normalizeCode(id)),
    ),
    env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(
      await hash(session), id, Date.now() + 1000 * 86_400_000,
    ),
  ]);
  return { id, session };
}

export const today = (): string => new Date().toISOString().slice(0, 10);

export const goal = (changes: Record<string, unknown> = {}) => ({
  title: 'Save', category: 'money', kind: 'total', target: 5000, unit: '$', step: 50,
  startDate: '2026-01-01', endDate: '2027-12-31', why: 'A house deposit',
  shared: false, shareAmounts: false, reminderTime: null, reminderDays: 127, ...changes,
});
