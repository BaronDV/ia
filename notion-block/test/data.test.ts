import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HABIT, type Resolution } from '../blocks/today/src/calc';

process.env.TZ = 'Asia/Manila';

/** A stand-in for Notion: rows are pushed, and saves are answered, by hand. */
type Row = { page: unknown; data: unknown };
const notion = vi.hoisted(() => ({
  push: {} as Record<string, (snapshot: unknown) => void>,
  created: [] as { properties: Record<string, any>; answer: (result: unknown) => void; fail: (e: Error) => void }[],
  updated: [] as { id: string; args: any; answer: (result: unknown) => void }[],
}));
vi.mock('@notionhq/custom-blocks/data-sources', () => ({
  NotionDataSource: {
    fromKey: (key: string) => ({
      createQuery: (options?: any) => ({
        subscribe: ({ onSnapshot }: any) => {
          notion.push[options?.filter ? `log:${options.filter.relation.contains}` : key] = onSnapshot;
          return () => {};
        },
      }),
      page: (id: string) => ({ updateByKey: (args: any) => new Promise((answer) => notion.updated.push({ id, args, answer })) }),
    }),
  },
}));
vi.mock('@notionhq/custom-blocks/pages', () => ({
  createPage: ({ properties }: any) => new Promise((answer, fail) => notion.created.push({ properties, answer, fail })),
}));

const row = (id: string, props: Record<string, any>, createdTime = '2027-03-01T01:00:00.000Z'): Row => ({
  page: { target: { pageId: id } },
  data: { createdTime, getPropertyByKey: (key: string) => props[key] ?? null },
});
const title = (s: string) => ({ type: 'title', title: [{ plainText: s }] });
const select = (name: string) => ({ type: 'select', select: { name } });
const date = (start: string | null) => ({ type: 'date', date: start ? { start } : null });
const number = (n: number | null) => ({ type: 'number', number: n });
const ok = (items: Row[], hasMore = false) => ({ status: 'success', items, hasMore });
const goal = (id: string, createdTime?: string) =>
  row(id, { name: title('Work out'), area: select('Fitness'), type: select(HABIT), target: number(3), start: date('2027-01-01'), end: date('2027-12-31') }, createdTime);
const entry = (id: string, day: string | null, amount: number | null = null) => row(id, { date: date(day), amount: number(amount) }, '2027-03-08T17:30:00.000Z');

let data: typeof import('../blocks/today/src/data');
let r: Resolution;
beforeEach(async () => {
  vi.resetModules();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  notion.created.length = notion.updated.length = 0;
  data = await import('../blocks/today/src/data');
  data.watch(() => {});
  notion.push.resolutions!(ok([goal('w')]));
  notion.push['log:w']!(ok([entry('old', '2027-03-08')]));
  r = data.state.resolutions[0]!;
});
const ids = () => data.entriesOf('w').map((e) => e.id);
const count = () => ids().length;

describe('loading', () => {
  it('waits for the entries before showing any totals', () => {
    notion.push.resolutions!(ok([goal('w'), goal('b')]));
    expect(data.state.loaded).toBe(false);
    notion.push['log:b']!(ok([]));
    expect(data.state.loaded).toBe(true);
  });
  it('skips rows that are not filled in, and keeps the order they were made', () => {
    notion.push.resolutions!(ok([goal('later', '2027-02-01T00:00:00.000Z'), row('blank', { name: title('') }), goal('first', '2027-01-01T00:00:00.000Z')]));
    expect(data.state.resolutions.map((x) => x.id)).toEqual(['first', 'later']);
  });
  it('uses the day an entry was made when it has no date', () => {
    notion.push['log:w']!(ok([entry('undated', null)]));
    expect(data.entriesOf('w')[0]!.day).toBe('2027-03-09'); // 1:30am in Manila
  });
  it('says when Notion holds back older entries', () => {
    notion.push['log:w']!(ok([entry('old', '2027-03-08')], true));
    expect(data.state.partial.has('w')).toBe(true);
  });
  it('explains a missing approval, and clears it once it works', () => {
    notion.push.resolutions!({ status: 'error', items: [], error: { code: 'grant_required', message: '' } });
    expect(data.state.error).toMatch(/Review access/);
    notion.push.resolutions!(ok([goal('w')]));
    expect(data.state.error).toBe('');
  });
});

describe('logging', () => {
  const success = (id: string) => ({ status: 'success', page: { target: { pageId: id } } });
  it('shows the entry at once and sends its name, link, day and amount', async () => {
    const saved = data.logEntry(r, 5, '2027-03-10');
    expect(count()).toBe(2);
    expect(notion.created[0]!.properties).toEqual({
      entry: title('Work out'),
      resolution: { type: 'relation', relation: [{ id: 'w' }] },
      date: date('2027-03-10'),
      amount: number(5),
    });
    notion.created[0]!.answer(success('new'));
    await saved;
    expect(ids()).toEqual(['new', 'old']);
  });
  it('leaves the amount out for a habit', () => {
    void data.logEntry(r, null, '2027-03-10');
    expect(notion.created[0]!.properties).not.toHaveProperty('amount');
  });
  it('never counts twice when the row arrives before the answer', async () => {
    const saved = data.logEntry(r, null, '2027-03-10');
    notion.push['log:w']!(ok([entry('new', '2027-03-10'), entry('old', '2027-03-08')]));
    expect(count()).toBe(2);
    notion.created[0]!.answer(success('new'));
    await saved;
    expect(ids()).toEqual(['new', 'old']);
  });
  it('never counts twice when the row arrives after the answer', async () => {
    const saved = data.logEntry(r, null, '2027-03-10');
    notion.created[0]!.answer(success('new'));
    await saved;
    notion.push['log:w']!(ok([entry('old', '2027-03-08')]));
    expect(count()).toBe(2);
    notion.push['log:w']!(ok([entry('new', '2027-03-10'), entry('old', '2027-03-08')]));
    expect(count()).toBe(2);
    notion.push['log:w']!(ok([entry('old', '2027-03-08')])); // deleted in Notion
    expect(count()).toBe(1);
  });
  it('takes the entry back when Notion refuses it', async () => {
    const saved = data.logEntry(r, null, '2027-03-10');
    notion.created[0]!.answer({ status: 'error', error: { code: 'permission_denied', message: '' } });
    await expect(saved).rejects.toThrow(/edit access/);
    expect(ids()).toEqual(['old']);
  });
  it('warns before a second try when it is unclear, and shows the row if it did save', async () => {
    const saved = data.logEntry(r, null, '2027-03-10');
    notion.created[0]!.answer({ status: 'error', error: { code: 'request_timeout', message: '' } });
    await expect(saved).rejects.toThrow(/Check your entries before you try again/);
    expect(ids()).toEqual(['old']);
    notion.push['log:w']!(ok([entry('new', '2027-03-10'), entry('old', '2027-03-08')]));
    expect(count()).toBe(2);
  });
  it('treats a crash as unclear too', async () => {
    const saved = data.logEntry(r, null, '2027-03-10');
    notion.created[0]!.fail(new Error('gone'));
    await expect(saved).rejects.toThrow(/didn't confirm/);
  });
});

describe('undo', () => {
  const old = () => data.entriesOf('w').find((e) => e.id === 'old')!;
  it('unlinks and archives that entry only', async () => {
    const gone = data.removeEntry(r, old());
    expect(count()).toBe(0);
    expect(notion.updated).toHaveLength(1);
    expect(notion.updated[0]).toMatchObject({ id: 'old', args: { properties: { resolution: { type: 'relation', relation: [] } }, isArchived: true } });
    notion.updated[0]!.answer({ status: 'success' });
    await gone;
    expect(count()).toBe(0);
  });
  it('puts the entry back when it fails', async () => {
    const gone = data.removeEntry(r, old());
    notion.updated[0]!.answer({ status: 'error', error: { code: 'update_page_failed', message: '' } });
    await expect(gone).rejects.toThrow(/didn't confirm/);
    expect(ids()).toEqual(['old']);
  });
});

describe('goals and reviews', () => {
  const values = { name: 'Read', area: 'Learning', type: 'Yearly total', target: 12, unit: 'books', why: '', start: '2027-01-01', end: '2027-12-31' };
  const success = { status: 'success', page: { target: { pageId: 'made' } } };
  it('adds a goal with every column', async () => {
    const saved = data.saveGoal(null, values);
    expect(notion.created[0]!.properties).toMatchObject({ name: title('Read'), area: select('Learning'), target: number(12), unit: { richText: [{ plainText: 'books' }] }, why: { richText: [] }, start: date('2027-01-01') });
    notion.created[0]!.answer(success);
    await saved;
  });
  it('changes the goal it was opened on, and nothing when refused', async () => {
    const saved = data.saveGoal('w', { ...values, name: 'Run' });
    expect(notion.updated[0]!.id).toBe('w');
    notion.updated[0]!.answer({ status: 'error', error: { code: 'permission_denied', message: '' } });
    await expect(saved).rejects.toThrow(/edit access/);
    expect(data.state.goals[0]!.name).toBe('Work out');
  });
  it('a second save changes the same review', async () => {
    const first = data.saveReview(null, '2027-03-01', { focus: 'a', well: '', blocked: '' });
    notion.created[0]!.answer(success);
    await first;
    expect(data.reviewOf('2027-03-01')).toMatchObject({ id: 'made', focus: 'a' });
    const second = data.saveReview(data.reviewOf('2027-03-01')!.id, '2027-03-01', { focus: 'b', well: '', blocked: '' });
    notion.updated[0]!.answer({ status: 'success' });
    await second;
    expect(notion.created).toHaveLength(1);
    expect(data.state.reviews).toHaveLength(1);
  });
});

describe('planning the year', () => {
  const made = { status: 'success', page: { target: { pageId: 'plan' } } };
  const checkbox = (value: boolean) => ({ type: 'checkbox', checkbox: value });
  beforeEach(() => vi.setSystemTime(new Date('2027-01-02T20:00:00+08:00')));
  it('makes one row, however fast the answers come', async () => {
    notion.push.plan!(ok([]));
    const first = data.savePlan({ proud: 'The move' });
    const second = data.savePlan({ word: 'Steady' });
    await vi.waitFor(() => expect(notion.created).toHaveLength(1));
    expect(notion.created[0]!.properties).toEqual({ year: title('2027'), proud: { type: 'rich_text', richText: [{ plainText: 'The move' }] } });
    notion.push.plan!(ok([])); // rows sent before the save finished
    notion.created[0]!.answer(made);
    await first;
    notion.push.plan!(ok([]));
    await vi.waitFor(() => expect(notion.updated).toHaveLength(1));
    expect(notion.updated[0]!.id).toBe('plan');
    notion.updated[0]!.answer({ status: 'success' });
    await second;
    expect(notion.created).toHaveLength(1);
    expect(data.state.plan).toMatchObject({ proud: 'The move', word: 'Steady', done: false });
  });
  it('carries on after a save that failed', async () => {
    const first = data.savePlan({ proud: 'x' });
    await vi.waitFor(() => expect(notion.created).toHaveLength(1));
    notion.created[0]!.answer({ status: 'error', error: { code: 'rate_limited', message: '' } });
    await expect(first).rejects.toThrow(/didn't save/);
    expect(data.state.plan).toBeNull();
    const second = data.savePlan({ proud: 'x', done: true });
    await vi.waitFor(() => expect(notion.created).toHaveLength(2));
    notion.created[1]!.answer(made);
    await second;
    expect(data.state.plan?.done).toBe(true);
  });
  it("uses this year's plan, and leaves planning out when nothing is connected", () => {
    notion.push.plan!(ok([row('old', { year: title('2026') }), row('now', { year: title('2027'), word: title('Steady'), done: checkbox(true) })]));
    expect(data.state).toMatchObject({ planOn: true, planReady: true, plan: { id: 'now', word: 'Steady', done: true } });
    notion.push.plan!({ status: 'error', error: { code: 'unmapped_data_source', message: '' } });
    notion.push.together!({ status: 'error', error: { code: 'unmapped_data_source', message: '' } });
    expect(data.state).toMatchObject({ planOn: false, planReady: true, togetherOn: false, error: '' });
  });
  it('puts a shared item back when its change is refused', async () => {
    notion.push.together!(ok([row('a', { name: title('Beach'), month: date('2027-04-01'), done: checkbox(false) })]));
    const item = data.state.together[0]!;
    const saved = data.saveTogether('a', { ...item, done: true });
    expect(data.state.together[0]!.done).toBe(true);
    notion.updated[0]!.answer({ status: 'error', error: { code: 'permission_denied', message: '' } });
    await expect(saved).rejects.toThrow(/edit access/);
    expect(data.state.together[0]).toMatchObject({ name: 'Beach', month: '2027-04-01', done: false });
  });
  it('removes a resolution by archiving it, and nothing else', async () => {
    const removed = data.archiveGoal('w', true);
    expect(notion.updated[0]).toMatchObject({ id: 'w', args: { isArchived: true } });
    expect(notion.updated[0]!.args.properties).toBeUndefined();
    notion.updated[0]!.answer({ status: 'success' });
    await removed;
    expect(data.state.goals).toEqual([]);
  });
});
