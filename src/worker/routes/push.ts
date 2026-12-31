import { Hono } from 'hono';
import { fromBase64Url } from '../crypto';
import type { AppEnv } from '../env';
import { ApiError, body, invalid } from '../http';
import { isPushEndpoint, notify, serverKeys } from '../push';
import { requireUser } from '../session';

export const push = new Hono<AppEnv>();
push.use('*', requireUser);

push.get('/key', async (c) => c.json({ key: (await serverKeys(c.env.DB)).publicKey }));

const bytes = (value: unknown): number => {
  try {
    return typeof value === 'string' ? fromBase64Url(value).length : 0;
  } catch {
    return 0;
  }
};

push.put('/subscription', async (c) => {
  const input = await body(c);
  const keys = (input.keys ?? {}) as { p256dh?: unknown; auth?: unknown };
  if (!isPushEndpoint(input.endpoint) || bytes(keys.p256dh) !== 65 || bytes(keys.auth) !== 16) {
    throw invalid("This browser's notifications aren't supported.");
  }
  const { id } = c.var.user;
  const db = c.env.DB;
  await db.batch([
    // The same device can change hands, so the newest sign-in owns it.
    db
      .prepare(
        `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, origin, created_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, origin = excluded.origin`,
      )
      .bind(input.endpoint, id, String(keys.p256dh), String(keys.auth), new URL(c.req.url).origin, Date.now()),
    db
      .prepare(
        `DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint NOT IN
           (SELECT endpoint FROM push_subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 10)`,
      )
      .bind(id, id),
  ]);
  return c.json({ ok: true });
});

push.delete('/subscription', async (c) => {
  const input = await body(c);
  await c.env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?')
    .bind(String(input.endpoint), c.var.user.id)
    .run();
  return c.json({ ok: true });
});

push.post('/test', async (c) => {
  const { delay } = await body(c);
  const seconds = typeof delay === 'number' ? Math.min(Math.max(delay, 0), 10) : 0;
  const sending = (async () => {
    if (seconds) await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    return notify(c.env.DB, c.var.user.id, {
      title: 'Reminders are working',
      body: "This is what they'll look like.",
      url: '/',
      tag: 'test',
    });
  })();
  // Locking the phone drops the connection, and the test still has to go out.
  c.executionCtx.waitUntil(sending);
  if (!(await sending)) throw new ApiError(502, 'push', "The test couldn't be delivered. Turn reminders off and on again, then retry.");
  return c.json({ ok: true });
});
