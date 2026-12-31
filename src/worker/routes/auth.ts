import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { isTimeZone } from '../../shared/dates';
import { fromBase64Url, hash, normalizeCode, randomCode, randomToken, toBase64Url } from '../crypto';
import type { AppEnv } from '../env';
import { ApiError, body, invalid, text } from '../http';
import { acceptInvite } from './friends';
import { endSession, requireUser, startSession } from '../session';

const FLOW_COOKIE = '__Host-flow';
const FLOW_LIFETIME = 5 * 60_000;
const MIN_SETUP_CODE = 12;

type AppContext = Context<AppEnv>;
type Flow = 'register' | 'login';

const site = (c: AppContext) => {
  const url = new URL(c.req.url);
  return { origin: url.origin, rpID: url.hostname };
};

/** 20 characters of 5 bits each: 100 bits, far beyond guessing. */
async function newRecoveryCode(): Promise<{ code: string; codeHash: string }> {
  const code = randomCode(20, 4);
  return { code, codeHash: await hash(normalizeCode(code)) };
}

async function rememberChallenge(c: AppContext, kind: Flow, challenge: string, userId: string | null) {
  const id = randomToken();
  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM challenges WHERE expires_at < ?').bind(now),
    c.env.DB.prepare('INSERT INTO challenges (id, kind, challenge, user_id, expires_at) VALUES (?, ?, ?, ?, ?)').bind(
      id, kind, challenge, userId, now + FLOW_LIFETIME,
    ),
  ]);
  setCookie(c, FLOW_COOKIE, id, {
    path: '/', secure: true, httpOnly: true, sameSite: 'Strict', maxAge: FLOW_LIFETIME / 1000,
  });
}

/** Deletes as it reads, so a challenge can only ever be used once. */
async function takeChallenge(c: AppContext, kind: Flow, userId: string | null): Promise<string> {
  const id = getCookie(c, FLOW_COOKIE);
  deleteCookie(c, FLOW_COOKIE, { path: '/', secure: true });
  const row =
    id &&
    (await c.env.DB.prepare(
      'DELETE FROM challenges WHERE id = ? AND kind = ? AND user_id IS ? AND expires_at > ? RETURNING challenge',
    )
      .bind(id, kind, userId, Date.now())
      .first<{ challenge: string }>());
  if (!row) throw new ApiError(400, 'expired', 'That took too long. Please try again.');
  return row.challenge;
}

export const auth = new Hono<AppEnv>();

/** Lets the first screen say whether this is a brand-new installation. */
auth.get('/status', async (c) => {
  const first = !(await c.env.DB.prepare('SELECT 1 FROM users LIMIT 1').first());
  return c.json({ first, setupReady: (c.env.SETUP_CODE?.trim().length ?? 0) >= MIN_SETUP_CODE });
});

auth.post('/signup', async (c) => {
  const input = await body(c);
  const name = text(input.name, 'Your name', 40, true);
  const code = text(input.code, 'The code', 200, true);
  if (!isTimeZone(input.timeZone)) throw invalid('Your time zone was not recognised.');

  const id = crypto.randomUUID();
  const recovery = await newRecoveryCode();
  const now = Date.now();
  const user = [id, name, input.timeZone, recovery.codeHash, now];

  const setup = c.env.SETUP_CODE?.trim();
  if (setup && setup.length >= MIN_SETUP_CODE && (await hash(setup)) === (await hash(code))) {
    // The condition is part of the insert, so two sign-ups can't both be first.
    const created = await c.env.DB.prepare(
      `INSERT INTO users (id, name, time_zone, recovery_hash, created_at)
       SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users)`,
    )
      .bind(...user)
      .run();
    if (!created.meta.changes) {
      throw new ApiError(403, 'code', 'The setup code only works once. Ask a friend who uses the app for an invite.');
    }
  } else {
    const invite = await hash(normalizeCode(code));
    const [created] = await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO users (id, name, time_zone, recovery_hash, created_at)
         SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM invites WHERE code_hash = ? AND used_by IS NULL AND expires_at > ?)`,
      ).bind(...user, invite, now),
      ...acceptInvite(c.env.DB, invite, id),
    ]);
    if (!created!.meta.changes) throw new ApiError(403, 'code', "That code didn't work. Check it and try again.");
  }

  await startSession(c, id);
  return c.json({ recoveryCode: recovery.code });
});

auth.post('/recover', async (c) => {
  const input = await body(c);
  const code = normalizeCode(text(input.code, 'The recovery code', 100, true));
  const user = await c.env.DB.prepare('SELECT id FROM users WHERE recovery_hash = ?')
    .bind(await hash(code))
    .first<{ id: string }>();
  if (!user) throw new ApiError(403, 'code', "That recovery code didn't work. Check it and try again.");
  await startSession(c, user.id);
  return c.json({ ok: true });
});

/** Replaces the recovery code. The old one stops working. */
auth.post('/recovery-code', requireUser, async (c) => {
  const recovery = await newRecoveryCode();
  await c.env.DB.prepare('UPDATE users SET recovery_hash = ? WHERE id = ?')
    .bind(recovery.codeHash, c.var.user.id)
    .run();
  return c.json({ recoveryCode: recovery.code });
});

auth.post('/logout', async (c) => {
  await endSession(c);
  return c.json({ ok: true });
});

/** Everything a person owns is deleted along with them by the database itself. */
auth.delete('/account', requireUser, async (c) => {
  const input = await body(c);
  if (typeof input.confirm !== 'string' || input.confirm.trim().toUpperCase() !== 'DELETE') {
    throw invalid('Type DELETE to confirm.');
  }
  await c.env.DB.batch([
    // The invite they joined with belongs to someone else, so it needs its own line.
    c.env.DB.prepare('DELETE FROM invites WHERE used_by = ?').bind(c.var.user.id),
    c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(c.var.user.id),
  ]);
  await endSession(c);
  return c.json({ ok: true });
});

// Passkeys ------------------------------------------------------------------

auth.post('/passkey/options', requireUser, async (c) => {
  const user = c.var.user;
  const { results } = await c.env.DB.prepare('SELECT id, transports FROM passkeys WHERE user_id = ?')
    .bind(user.id)
    .all<{ id: string; transports: string }>();
  const options = await generateRegistrationOptions({
    rpName: 'On Pace',
    rpID: site(c).rpID,
    userName: user.name,
    userDisplayName: user.name,
    userID: new TextEncoder().encode(user.id),
    attestationType: 'none',
    excludeCredentials: results.map((key) => ({ id: key.id, transports: JSON.parse(key.transports) })),
    // A discoverable key means signing in needs no username.
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  await rememberChallenge(c, 'register', options.challenge, user.id);
  return c.json(options);
});

auth.post('/passkey/verify', requireUser, async (c) => {
  const user = c.var.user;
  const input = await body(c);
  const challenge = await takeChallenge(c, 'register', user.id);
  const { origin, rpID } = site(c);
  const result = await verifyRegistrationResponse({
    response: input.response as never,
    expectedChallenge: challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
  }).catch(() => ({ verified: false as const, registrationInfo: undefined }));
  if (!result.verified) throw invalid("That passkey couldn't be saved. Please try again.");

  const { credential } = result.registrationInfo;
  await c.env.DB.prepare(
    'INSERT INTO passkeys (id, user_id, public_key, counter, transports, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(
      credential.id, user.id, toBase64Url(credential.publicKey), credential.counter,
      JSON.stringify(credential.transports ?? []), Date.now(),
    )
    .run();
  return c.json({ ok: true });
});

auth.post('/login/options', async (c) => {
  const options = await generateAuthenticationOptions({ rpID: site(c).rpID, userVerification: 'required' });
  await rememberChallenge(c, 'login', options.challenge, null);
  return c.json(options);
});

auth.post('/login/verify', async (c) => {
  const input = await body(c);
  const response = input.response as { id?: unknown } | undefined;
  const challenge = await takeChallenge(c, 'login', null);
  const failed = new ApiError(403, 'passkey', "That passkey isn't linked to an account here. Try your recovery code.");
  if (typeof response?.id !== 'string') throw failed;

  const key = await c.env.DB.prepare('SELECT * FROM passkeys WHERE id = ?')
    .bind(response.id)
    .first<{ id: string; user_id: string; public_key: string; counter: number; transports: string }>();
  if (!key) throw failed;

  const { origin, rpID } = site(c);
  const result = await verifyAuthenticationResponse({
    response: response as never,
    expectedChallenge: challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    credential: {
      id: key.id,
      publicKey: fromBase64Url(key.public_key),
      counter: key.counter,
      transports: JSON.parse(key.transports),
    },
  }).catch(() => null);
  if (!result?.verified) throw failed;

  await c.env.DB.prepare('UPDATE passkeys SET counter = ? WHERE id = ?')
    .bind(result.authenticationInfo.newCounter, key.id)
    .run();
  await startSession(c, key.user_id);
  return c.json({ ok: true });
});
