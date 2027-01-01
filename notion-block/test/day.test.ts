import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.TZ = 'Asia/Manila';

/** A stand-in for Notion: rows are pushed, and saves are answered, by hand. */
const notion = vi.hoisted(() => ({
  push: {} as Record<string, (snapshot: unknown) => void>,
  asked: {} as Record<string, any>,
  created: [] as { properties: Record<string, any>; answer: (result: unknown) => void }[],
  updated: [] as { id: string; args: any; answer: (result: unknown) => void }[],
}));
vi.mock('@notionhq/custom-blocks/data-sources', () => ({
  NotionDataSource: {
    fromKey: (key: string) => ({
      createQuery: (options?: any) => ({ subscribe: ({ onSnapshot }: any) => ((notion.push[key] = onSnapshot), (notion.asked[key] = options), () => {}) }),
      page: (id: string) => ({ updateByKey: (args: any) => new Promise((answer) => notion.updated.push({ id, args, answer })) }),
    }),
  },
}));
vi.mock('@notionhq/custom-blocks/pages', () => ({
  createPage: ({ properties }: any) => new Promise((answer) => notion.created.push({ properties, answer })),
}));

const row = (id: string, props: Record<string, any>, createdTime = '2027-03-10T01:00:00.000Z') => ({
  page: { target: { pageId: id } },
  data: { createdTime, getPropertyByKey: (key: string) => props[key] ?? null },
});
const title = (s: string) => ({ type: 'title', title: [{ plainText: s }] });
const task = (id: string, due: string, status = 'To Do') => row(id, { name: title(id), status: { type: 'select', select: { name: status } }, due: { type: 'date', date: { start: due } } });
const note = (id: string, createdTime: string, words = '') => row(id, { name: title(id), created: { type: 'created_time', createdTime }, words: { type: 'rich_text', richText: words ? [{ plainText: words }] : [] } });
const ok = (items: unknown[]) => ({ status: 'success', items, hasMore: false });
const made = (id: string) => ({ status: 'success', page: { target: { pageId: id } } });
const saved = { status: 'success' };
const refused = { status: 'error', error: { code: 'permission_denied', message: '' } };
const tick = () => vi.advanceTimersByTimeAsync(0);

let data: typeof import('../blocks/day/src/data');
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ now: new Date('2027-03-10T21:00:00+08:00') });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  notion.created.length = notion.updated.length = 0;
  data = await import('../blocks/day/src/data');
  data.watch(() => {});
  notion.push.tasks!(ok([task('a', '2027-03-10')]));
  notion.push.notes!(ok([]));
});
const names = () => data.things().map((t) => t.name);

describe('the day', () => {
  it('ends at 4am', () => {
    vi.setSystemTime(new Date('2027-03-11T03:59:00+08:00'));
    expect(data.day()).toBe('2027-03-10');
    vi.setSystemTime(new Date('2027-03-11T04:00:00+08:00'));
    expect(data.day()).toBe('2027-03-11');
  });
  it('shows today, and brings up only recent things that are still open', () => {
    notion.push.tasks!(ok([task('today', '2027-03-10'), task('done', '2027-03-10', 'Done'), task('gone', '2027-03-10', 'Archived'), task('old', '2027-03-01'), task('finished', '2027-03-09', 'Done'), task('ancient', '2027-02-01'), task('waiting', '2027-03-09', 'Waiting')]));
    expect(names()).toEqual(['today', 'done']);
    expect(data.leftOver().map((t) => t.name)).toEqual(['waiting', 'old']);
  });
  it('counts a note written after midnight for the evening before', () => {
    notion.push.notes!(ok([note('late', '2027-03-09T17:30:00.000Z')])); // 1:30am on the 10th
    expect(data.learned()).toBeUndefined();
    expect(data.before()?.day).toBe('2027-03-09');
  });
});

describe('saving', () => {
  it('shows a new thing once, even when its row arrives before the answer', async () => {
    const saving = data.addThing('b');
    expect(names()).toEqual(['a', 'b']);
    await tick();
    notion.push.tasks!(ok([task('a', '2027-03-10'), task('b', '2027-03-10')]));
    expect(names()).toEqual(['a', 'b']);
    notion.created[0]!.answer(made('b'));
    await saving;
    expect(names()).toEqual(['a', 'b']);
  });
  it('can be ticked while it is still being added', async () => {
    void data.addThing('b');
    void data.setStatus(data.things()[1]!, 'Done');
    await tick();
    expect(notion.updated).toHaveLength(0);
    notion.created[0]!.answer(made('b'));
    await tick();
    expect(notion.updated[0]).toMatchObject({ id: 'b', args: { properties: { status: { select: { name: 'Done' } } } } });
    expect(data.things()[1]!.status).toBe('Done');
  });
  it('takes back what was not saved', async () => {
    const adding = expect(data.addThing('b')).rejects.toThrow('edit access');
    await tick();
    notion.created[0]!.answer(refused);
    await adding;
    expect(names()).toEqual(['a']);
    const ticking = expect(data.setStatus(data.things()[0]!, 'Done')).rejects.toThrow('edit access');
    expect(data.things()[0]!.status).toBe('Done');
    await tick();
    notion.updated[0]!.answer(refused);
    await ticking;
    expect(data.things()[0]!.status).toBe('To Do');
  });
  it('sends quick taps one after the other, and keeps the last', async () => {
    void data.setStatus(data.things()[0]!, 'Done');
    void data.setStatus(data.things()[0]!, 'To Do');
    await tick();
    expect(notion.updated).toHaveLength(1);
    notion.push.tasks!(ok([task('a', '2027-03-10', 'Done')]));
    expect(data.things()[0]!.status).toBe('To Do');
    notion.updated[0]!.answer(saved);
    await tick();
    notion.updated[1]!.answer(saved);
    await tick();
    notion.push.tasks!(ok([task('a', '2027-03-10', 'In Progress')])); // changed in Notion afterwards
    expect(data.things()[0]!.status).toBe('In Progress');
  });
  it('keeps one note a day, and never asks for notes written by hand', async () => {
    expect(notion.asked.notes.filter).toEqual({ key: 'source', richText: { equals: 'My day' } });
    void data.saveLearned('First');
    void data.saveLearned('Second');
    await tick();
    notion.created[0]!.answer(made('n'));
    await tick();
    expect(notion.created).toHaveLength(1);
    expect(notion.created[0]!.properties).toMatchObject({ type: { select: { name: 'Concept' } }, source: { richText: [{ plainText: 'My day' }] } });
    expect(notion.updated[0]!.id).toBe('n');
    expect(data.learned()?.text).toBe('Second');
  });
  it('shows what you wrote after it became a question, and changes the answer', async () => {
    notion.push.notes!(ok([note('Why?', '2027-03-10T05:00:00Z', 'Because.')]));
    expect(data.learned()?.text).toBe('Because.');
    void data.saveLearned('Because of this.');
    expect(data.learned()?.text).toBe('Because of this.');
    await tick();
    expect(notion.updated[0]!.args.properties).toEqual({ words: { type: 'rich_text', richText: [{ plainText: 'Because of this.' }] } });
  });
});
