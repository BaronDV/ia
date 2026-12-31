import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { api, person, SETUP_CODE } from './helpers';

const signup = (code: string, origin?: string | null) =>
  api('POST', '/auth/signup', { body: { name: 'Sam', timeZone: 'Europe/Madrid', code }, origin });

describe('signing up and in', () => {
  it('creates its own tables, then lets only the first person use the setup code', async () => {
    expect((await api('GET', '/auth/status')).body).toEqual({ first: true, setupReady: true });
    expect((await signup('wrong-code')).status).toBe(403);
    expect((await signup(SETUP_CODE, 'https://evil.example')).status).toBe(403);
    expect((await signup(SETUP_CODE, null)).status).toBe(403);

    // Two attempts at the same moment must still create one account.
    const attempts = await Promise.all([signup(SETUP_CODE), signup(SETUP_CODE), signup(SETUP_CODE)]);
    expect(attempts.map((a) => a.status).sort()).toEqual([200, 403, 403]);
    expect((await api('GET', '/auth/status')).body.first).toBe(false);

    const winner = attempts.find((a) => a.status === 200)!;
    const state = await api('GET', '/state', { as: winner.cookie! });
    expect(state.body.me).toMatchObject({ name: 'Sam', timeZone: 'Europe/Madrid', passkeys: 0 });

    // The recovery code works however it is typed, and never appears in storage.
    const code: string = winner.body.recoveryCode;
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){4}[0-9A-HJKMNP-TV-Z]{4}$/);
    const typed = code.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o').replaceAll('1', 'l');
    const recovered = await api('POST', '/auth/recover', { body: { code: typed } });
    expect(recovered.status).toBe(200);
    expect((await api('GET', '/state', { as: recovered.cookie! })).status).toBe(200);
    const dump = JSON.stringify((await env.DB.prepare('SELECT * FROM users').all()).results);
    expect(dump).not.toContain(code);
    expect(dump).not.toContain(code.replaceAll('-', ''));

    // A new code retires the old one.
    const renewed = await api('POST', '/auth/recovery-code', { as: winner.cookie!, body: {} });
    expect((await api('POST', '/auth/recover', { body: { code } })).status).toBe(403);
    expect((await api('POST', '/auth/recover', { body: { code: renewed.body.recoveryCode } })).status).toBe(200);
  });

  it('requires a live session', async () => {
    const { session } = await person('Ana');
    expect((await api('GET', '/state')).status).toBe(401);
    expect((await api('GET', '/state', { as: 'made-up' })).status).toBe(401);
    expect((await api('GET', '/state', { as: session })).status).toBe(200);
    await api('POST', '/auth/logout', { as: session });
    expect((await api('GET', '/state', { as: session })).status).toBe(401);
  });

  it('rejects an expired session', async () => {
    const { id, session } = await person('Old');
    await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE user_id = ?').bind(Date.now() - 1, id).run();
    expect((await api('GET', '/state', { as: session })).status).toBe(401);
  });

  it('needs a fresh challenge for a passkey', async () => {
    const reply = await api('POST', '/auth/login/verify', { body: { response: { id: 'abc' } } });
    expect(reply.body.error.code).toBe('expired');
  });
});
