import { describe, expect, it } from 'vitest';
import { api, goal, person, today } from './helpers';

const entry = (resolutionId: string, changes = {}) => ({ resolutionId, date: today(), amount: 50, note: '', ...changes });

describe('resolutions', () => {
  it('saves, edits, archives and deletes', async () => {
    const { session: as } = await person('Ana');
    const { body } = await api('POST', '/resolutions', { as, body: goal() });
    await api('PUT', `/resolutions/${body.id}`, { as, body: goal({ title: 'House fund', archived: true }) });
    let state = (await api('GET', '/state', { as })).body;
    expect(state.resolutions).toMatchObject([{ id: body.id, title: 'House fund', archived: true, why: 'A house deposit' }]);
    // Its entries go with it.
    await api('PUT', `/entries/${crypto.randomUUID()}`, { as, body: entry(body.id) });
    expect((await api('DELETE', `/resolutions/${body.id}`, { as })).status).toBe(200);
    state = (await api('GET', '/state', { as })).body;
    expect([state.resolutions, state.entries]).toEqual([[], []]);
  });

  it('explains what is wrong with bad input', async () => {
    const { session: as } = await person('Ana');
    const bad: [Record<string, unknown>, RegExp][] = [
      [{ title: '  ' }, /name can't be empty/],
      [{ target: 0 }, /more than zero/],
      [{ target: '5000' }, /more than zero/],
      [{ step: 6000 }, /can't be more than the target/],
      [{ kind: 'weekly', target: 8 }, /between 1 and 7/],
      [{ endDate: '2025-01-01' }, /after the start/],
      [{ startDate: '2027-02-30' }, /start and end date/],
      [{ reminderTime: '18:07' }, /quarter hour/],
      [{ reminderDays: 0 }, /at least one reminder day/],
      [{ category: 'nope' }, /type of resolution/],
    ];
    for (const [changes, message] of bad) {
      const reply = await api('POST', '/resolutions', { as, body: goal(changes) });
      expect(reply.status).toBe(400);
      expect(reply.body.error.message).toMatch(message);
    }
  });

  it('never changes a habit into a total', async () => {
    const { session: as } = await person('Ana');
    const { body } = await api('POST', '/resolutions', { as, body: goal() });
    const reply = await api('PUT', `/resolutions/${body.id}`, { as, body: goal({ kind: 'weekly', target: 3 }) });
    expect(reply.status).toBe(404);
  });
});

describe('entries', () => {
  it('counts an entry once however often it is sent', async () => {
    const { session: as } = await person('Ana');
    const { body } = await api('POST', '/resolutions', { as, body: goal() });
    const id = crypto.randomUUID();
    await Promise.all([1, 2, 3].map(() => api('PUT', `/entries/${id}`, { as, body: entry(body.id) })));
    await api('PUT', `/entries/${id}`, { as, body: entry(body.id, { amount: 75.129 }) });
    expect((await api('GET', '/state', { as })).body.entries).toMatchObject([{ id, amount: 75.13 }]);
    expect((await api('DELETE', `/entries/${id}`, { as })).status).toBe(200);
    expect((await api('DELETE', `/entries/${id}`, { as })).status).toBe(200);
  });

  it('refuses the future and nonsense amounts', async () => {
    const { session: as } = await person('Ana');
    const { body } = await api('POST', '/resolutions', { as, body: goal() });
    for (const changes of [{ date: '2099-01-01' }, { amount: -5 }, { amount: 0 }, { date: 'soon' }]) {
      const reply = await api('PUT', `/entries/${crypto.randomUUID()}`, { as, body: entry(body.id, changes) });
      expect(reply.status).toBe(400);
    }
  });
});

it("keeps strangers out of each other's data", async () => {
  const ana = await person('Ana');
  const eve = await person('Eve');
  const { body } = await api('POST', '/resolutions', { as: ana.session, body: goal() });
  const id = crypto.randomUUID();
  await api('PUT', `/entries/${id}`, { as: ana.session, body: entry(body.id) });

  const as = eve.session;
  expect((await api('PUT', `/resolutions/${body.id}`, { as, body: goal({ title: 'Hacked' }) })).status).toBe(404);
  expect((await api('DELETE', `/resolutions/${body.id}`, { as })).status).toBe(404);
  expect((await api('PUT', `/entries/${crypto.randomUUID()}`, { as, body: entry(body.id) })).status).toBe(404);
  // Reusing Ana's entry id must not overwrite it, even through Eve's own resolution.
  const own = await api('POST', '/resolutions', { as, body: goal() });
  expect((await api('PUT', `/entries/${id}`, { as, body: entry(own.body.id, { amount: 1 }) })).status).toBe(404);
  await api('DELETE', `/entries/${id}`, { as });

  const state = (await api('GET', '/state', { as: ana.session })).body;
  expect(state.resolutions[0].title).toBe('Save');
  expect(state.entries).toMatchObject([{ id, amount: 50 }]);
  expect((await api('GET', '/state', { as })).body.entries).toEqual([]);
});
