import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { api, goal, person, today } from './helpers';

const invite = async (as: string): Promise<string> => (await api('POST', '/friends/invites', { as, body: {} })).body.code;

async function pair() {
  const ana = await person('Ana');
  const ben = await person('Ben');
  const accepted = await api('POST', '/friends/accept', { as: ben.session, body: { code: await invite(ana.session) } });
  expect(accepted.status).toBe(200);
  return { ana, ben };
}

const seen = async (as: string) => (await api('GET', '/friends', { as })).body.friends;

describe('invites', () => {
  it('creates an account and connects the two people, once', async () => {
    const ana = await person('Ana');
    const code = await invite(ana.session);
    const signup = (name: string, value = code) => api('POST', '/auth/signup', { body: { name, timeZone: 'UTC', code: value } });
    // Typed by hand, and used by three people at the same moment.
    const attempts = await Promise.all([signup('Ben', code.toLowerCase()), signup('Cat'), signup('Dan')]);
    expect(attempts.map((a) => a.status).sort()).toEqual([200, 403, 403]);
    const winner = attempts.find((a) => a.status === 200)!;
    expect(await seen(ana.session)).toHaveLength(1);
    expect(await seen(winner.cookie!)).toMatchObject([{ id: ana.id, name: 'Ana', resolutions: [], review: null }]);
    const strays = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE name IN ('Ben', 'Cat', 'Dan')").first<{ n: number }>();
    expect(strays!.n).toBe(1);
  });

  it('refuses expired, replaced and own invites', async () => {
    const ana = await person('Ana');
    const ben = await person('Ben');
    const accept = async (as: string, code: string) => (await api('POST', '/friends/accept', { as, body: { code } })).status;
    const first = await invite(ana.session);
    const second = await invite(ana.session);
    expect(await accept(ben.session, first)).toBe(403);
    expect(await accept(ana.session, second)).toBe(403);
    await env.DB.prepare('UPDATE invites SET expires_at = 1 WHERE inviter_id = ?').bind(ana.id).run();
    expect(await accept(ben.session, second)).toBe(403);
    expect(await seen(ben.session)).toEqual([]);
  });
});

describe('what a friend sees', () => {
  it('shows only what was shared, and hides amounts by default', async () => {
    const { ana, ben } = await pair();
    const as = ana.session;
    const add = async (changes: Record<string, unknown>) => (await api('POST', '/resolutions', { as, body: goal(changes) })).body.id as string;
    await add({ title: 'SECRET-PRIVATE' });
    const archived = await add({ title: 'SECRET-ARCHIVED', shared: true });
    await api('PUT', `/resolutions/${archived}`, { as, body: { ...goal({ title: 'SECRET-ARCHIVED', shared: true }), archived: true } });
    const fund = await add({ title: 'House fund', why: 'SECRET-WHY', shared: true });
    const books = await add({ title: 'Read', category: 'learning', target: 24, unit: 'books', step: 1, shared: true, shareAmounts: true });
    const log = (resolutionId: string, amount: number) =>
      api('PUT', `/entries/${crypto.randomUUID()}`, { as, body: { resolutionId, date: today(), amount, note: 'SECRET-NOTE' } });
    await log(fund, 1234.56);
    await log(books, 20);
    await api('PUT', '/reviews/2020-01-06', { as, body: { wentWell: 'SECRET-OLD', focus: '', shared: true } });

    const [friend] = await seen(ben.session);
    expect(friend.resolutions.map((r: any) => r.title)).toEqual(['House fund', 'Read']);
    expect(friend.resolutions[0]).toMatchObject({ kind: 'total', percent: 24, loggedToday: true });
    expect(friend.resolutions[1].summary).toMatch(/books ahead of pace/);
    expect(friend.review).toBeNull();
    // Nothing private anywhere in the reply, whatever field it might hide in.
    const reply = JSON.stringify(friend);
    for (const secret of ['SECRET', '1234', '1,234', '5000', '5,000', '3765', '$']) expect(reply).not.toContain(secret);
  });

  it('shows a review only when it is shared', async () => {
    const { ana, ben } = await pair();
    const monday = (await import('../src/shared/dates')).weekStart(today());
    const put = (shared: boolean) => api('PUT', `/reviews/${monday}`, { as: ana.session, body: { wentWell: 'Ran twice', focus: 'Sleep', shared } });
    await put(false);
    expect((await seen(ben.session))[0].review).toBeNull();
    await put(true);
    expect((await seen(ben.session))[0].review).toEqual({ weekStart: monday, wentWell: 'Ran twice', focus: 'Sleep' });
  });

  it('is closed to strangers, and ends when either person leaves', async () => {
    const { ana, ben } = await pair();
    const eve = await person('Eve');
    expect(await seen(eve.session)).toEqual([]);
    const cheer = { kind: 'cheer', message: 'Hi' };
    expect((await api('POST', `/friends/${ana.id}/cheers`, { as: eve.session, body: cheer })).status).toBe(404);
    expect((await api('DELETE', `/friends/${ana.id}`, { as: eve.session })).status).toBe(404);
    await api('DELETE', `/friends/${ana.id}`, { as: ben.session });
    expect(await seen(ana.session)).toEqual([]);
    expect((await api('POST', `/friends/${ben.id}/cheers`, { as: ana.session, body: cheer })).status).toBe(404);
  });
});

it('delivers cheers, and allows one nudge a day', async () => {
  const { ana, ben } = await pair();
  const send = (kind: string, message: string) => api('POST', `/friends/${ana.id}/cheers`, { as: ben.session, body: { kind, message } });
  expect((await send('cheer', 'Great week!')).status).toBe(200);
  const nudges = await Promise.all([send('nudge', 'Gym today?'), send('nudge', 'Gym today?')]);
  expect(nudges.map((n) => n.status).sort()).toEqual([200, 429]);
  expect((await seen(ben.session))[0].nudgedToday).toBe(true);
  expect((await seen(ana.session))[0].nudgedToday).toBe(false);

  const inbox = async () => (await api('GET', '/state', { as: ana.session })).body.cheers;
  expect((await inbox()).map((c: any) => [c.fromName, c.kind]).sort()).toEqual([['Ben', 'cheer'], ['Ben', 'nudge']]);
  await api('POST', '/friends/seen', { as: ana.session, body: {} });
  expect(await inbox()).toEqual([]);
});

it('deletes an account and everything in it, and leaves the friend alone', async () => {
  const { ana, ben } = await pair();
  const { body } = await api('POST', '/resolutions', { as: ana.session, body: goal() });
  await api('PUT', `/entries/${crypto.randomUUID()}`, { as: ana.session, body: { resolutionId: body.id, date: today(), amount: 5, note: '' } });
  await api('POST', '/resolutions', { as: ben.session, body: goal() });
  await api('POST', `/friends/${ana.id}/cheers`, { as: ben.session, body: { kind: 'cheer', message: 'Hi' } });

  expect((await api('DELETE', '/auth/account', { as: ana.session, body: { confirm: 'yes' } })).status).toBe(400);
  expect((await api('DELETE', '/auth/account', { as: ana.session, body: { confirm: 'delete' } })).status).toBe(200);
  expect((await api('GET', '/state', { as: ana.session })).status).toBe(401);

  const kept = await person('Cat');
  const guest = await person('Dan');
  await api('POST', '/friends/accept', { as: guest.session, body: { code: await invite(kept.session) } });
  await api('DELETE', '/auth/account', { as: guest.session, body: { confirm: 'DELETE' } });

  // Search every table for any trace of the two deleted accounts.
  const tables = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'").all<{ name: string }>();
  expect(tables.results.length).toBeGreaterThan(10);
  for (const { name } of tables.results) {
    const rows = JSON.stringify((await env.DB.prepare(`SELECT * FROM ${name}`).all()).results);
    for (const { id } of [ana, guest]) expect(rows).not.toContain(id);
  }
  expect((await api('GET', '/state', { as: ben.session })).body.resolutions).toHaveLength(1);
  expect(await seen(ben.session)).toEqual([]);
});
