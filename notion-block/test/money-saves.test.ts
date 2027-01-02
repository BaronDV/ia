import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.TZ = 'Asia/Manila';
/** A stand-in for Notion: rows are pushed, and saves are answered, by hand. */
const notion = vi.hoisted(() => ({
  push: {} as Record<string, ((snapshot: unknown) => void)[]>,
  created: [] as { source: string; properties: Record<string, any>; answer: (result: unknown) => void }[],
  updated: [] as { id: string; args: any; answer: (result: unknown) => void }[],
}));
vi.mock('@notionhq/custom-blocks/data-sources', () => ({
  NotionDataSource: {
    fromKey: (key: string) => ({
      key,
      subscribe: () => () => {},
      createQuery: () => ({ subscribe: ({ onSnapshot }: any) => ((notion.push[key] ??= []).push(onSnapshot), () => {}) }),
      page: (id: string) => ({ updateByKey: (args: any) => new Promise((answer) => notion.updated.push({ id, args, answer })) }),
    }),
  },
}));
vi.mock('@notionhq/custom-blocks/pages', () => ({ createPage: ({ parent, properties }: any) => new Promise((answer) => notion.created.push({ source: parent.key, properties, answer })) }));

const row = (id: string, props: Record<string, any> = {}) => ({ page: { target: { pageId: id } }, data: { createdTime: '2027-01-09T02:00:00Z', getPropertyByKey: (key: string) => props[key] ?? (key === 'name' ? { type: 'title', title: [{ plainText: id }] } : null) } });
const number = (n: number) => ({ type: 'number', number: n });
const day = (start: string) => ({ type: 'date', date: { start } });
const ok = (...items: unknown[]) => ({ status: 'success', items, hasMore: false });
const made = (id: string) => ({ status: 'success', page: { target: { pageId: id } } });
const refused = { status: 'error', error: { code: 'permission_denied', message: '' } };
const saved = { status: 'success' };
const tick = () => vi.advanceTimersByTimeAsync(0);

describe('saving money', () => {
  let data: typeof import('../blocks/money/src/data');
  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers({ now: new Date('2027-01-12T13:00:00+08:00') });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    notion.push = {};
    notion.created.length = notion.updated.length = 0;
    data = await import('../blocks/money/src/data');
    data.watch(() => {});
    expect(data.opening()).toBe(true);
    notion.push.budget![0]!(ok());
    notion.push.spending![0]!(ok(row('lunch', { amount: number(180.5), day: day('2027-01-12') })));
    notion.push.spending![1]!(ok(row('no day', { amount: number(20) })));
    notion.push.shared![0]!(ok(row('dinner', { me: number(900), split: { type: 'checkbox', checkbox: true }, day: day('2027-01-12') })));
    expect(data.opening()).toBe(false);
  });
  const entry = { name: '', amount: 9050, category: 'Food', day: '2027-01-12' };
  const names = () => data.spending.rows().map((s) => s.name).sort();

  it('a row without a day counts on the day it was made', () => expect(data.sums('2027-01-10').spent).toBe(18050 + 2000 + 45000));
  it('sends pesos and the category as a name, and only the columns it has', async () => {
    void data.spend(entry);
    await tick();
    expect(notion.created[0]!.source).toBe('spending');
    expect(notion.created[0]!.properties).toEqual({ name: { type: 'title', title: [{ plainText: 'Food' }] }, amount: number(90.5), day: day('2027-01-12'), category: { type: 'select', select: { name: 'Food' } } });
  });
  it('a save that is refused takes the expense back, and says why', async () => {
    const save = data.spend(entry);
    expect(names()).toContain('Food');
    await tick();
    notion.created[0]!.answer(refused);
    await expect(save).rejects.toThrow('edit access');
    expect(names()).toEqual(['lunch', 'no day']);
  });
  it('a removal that is refused brings it back', async () => {
    const removal = data.spending.remove('lunch');
    await tick();
    expect(names()).toEqual(['no day']);
    notion.updated[0]!.answer(refused);
    await expect(removal).rejects.toThrow('edit access');
    expect(names()).toEqual(['lunch', 'no day']);
  });
  it('undo right after adding waits for the save, and removes the right row', async () => {
    const save = data.spend(entry);
    const undo = save.then(data.spending.remove);
    await tick();
    notion.created[0]!.answer(made('new one'));
    await tick();
    expect(notion.updated.map((u) => [u.id, u.args])).toEqual([['new one', { isArchived: true }]]);
    expect(names()).toEqual(['lunch', 'no day']);
    notion.updated[0]!.answer(saved);
    await undo;
  });
  it('a settle that is refused still says who owes who', async () => {
    const open = data.shared.rows();
    const settling = data.settle(open);
    expect(data.shared.rows()[0]!.settled).toBe(true);
    await tick();
    notion.updated[0]!.answer(refused);
    await expect(settling).rejects.toThrow();
    expect(data.shared.rows()[0]!.settled).toBe(false);
  });
});
