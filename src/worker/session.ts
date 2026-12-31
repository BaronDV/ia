import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { hash, randomToken } from './crypto';
import type { AppEnv, User } from './env';
import { ApiError } from './http';

const COOKIE = '__Host-session';
const DAY = 86_400_000;
const LIFETIME = 180 * DAY;
const cookie = { path: '/', secure: true, httpOnly: true, sameSite: 'Lax' } as const;

export async function startSession(c: Context<AppEnv>, userId: string): Promise<void> {
  const token = randomToken();
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()),
    c.env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(
      await hash(token),
      userId,
      Date.now() + LIFETIME,
    ),
  ]);
  setCookie(c, COOKIE, token, { ...cookie, maxAge: LIFETIME / 1000 });
}

export async function endSession(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await hash(token)).run();
  deleteCookie(c, COOKIE, cookie);
}

export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, COOKIE);
  const now = Date.now();
  const row =
    token &&
    (await c.env.DB.prepare(
      `SELECT u.id, u.name, u.time_zone, u.review_time, s.token_hash, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
      .bind(await hash(token), now)
      .first<User & { token_hash: string; expires_at: number }>());
  if (!row) throw new ApiError(401, 'signed_out', 'Please sign in again.');

  // Regular use keeps you signed in. Written at most once a month to save quota.
  if (row.expires_at - now < LIFETIME - 30 * DAY) {
    await c.env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?')
      .bind(now + LIFETIME, row.token_hash)
      .run();
    setCookie(c, COOKIE, token, { ...cookie, maxAge: LIFETIME / 1000 });
  }
  c.set('user', { id: row.id, name: row.name, time_zone: row.time_zone, review_time: row.review_time });
  await next();
};
