import { beforeEach, describe, expect, it, vi } from 'vitest';
import { book, fileOf, find, plain, stepsOf, upper } from '../blocks/playbook/src/book';
import { DONE, NOW, PLAN, dueOn, goal, jobs, progress, quizable, readLog, reading, reviewSteps, reviews, weekDone, writeLog, type All, type Course, type Row } from '../blocks/playbook/src/rules';

process.env.TZ = 'Asia/Manila';

/** A stand-in for Notion: rows are pushed, and saves are answered, by hand. */
const notion = vi.hoisted(() => ({
  push: {} as Record<string, (snapshot: unknown) => void>,
  created: [] as { properties: Record<string, any>; answer: (result: unknown) => void }[],
  updated: [] as { id: string; args: any; answer: (result: unknown) => void }[],
}));
vi.mock('@notionhq/custom-blocks/navigation', () => ({ openPage: vi.fn(), openExternalUrl: vi.fn() }));
vi.mock('@notionhq/custom-blocks/data-sources', () => ({
  NotionDataSource: {
    fromKey: (key: string) => ({
      createQuery: () => ({ subscribe: ({ onSnapshot }: any) => ((notion.push[key] = onSnapshot), () => {}) }),
      page: (id: string) => ({ updateByKey: (args: any) => new Promise((answer) => notion.updated.push({ id, args, answer })) }),
    }),
  },
}));
vi.mock('@notionhq/custom-blocks/pages', () => ({
  createPage: ({ properties }: any) => new Promise((answer) => notion.created.push({ properties, answer })),
}));

const [m1, m2, m3] = book.modules as [(typeof book.modules)[0], (typeof book.modules)[0], (typeof book.modules)[0]];
const row = (key: string, values: Partial<Row> = {}): Row => ({ id: key, name: key, key, steps: [], first: '', reviews: ['', '', ''], hours: null, words: '', ...values });
const every = (m = m1, deep = false) => stepsOf(m).filter((s) => s.deep === deep).map((s) => s.key);
const readAll = (m = m1) => stepsOf(m).filter((s) => !s.deep && (s.kind === 'idea' || s.kind === 'question')).map((s) => s.key);
const course = (name: string, status: string): Course => ({ id: name, name, status });
const all = (rows: Row[] = [], courses: Course[] = []): All => ({ rows, courses });
const what = (now: All, day: string) => jobs(now, day).map((j) => (j.do === 'log' ? 'log' : `${j.do} ${j.module.label}`));
// In March 2027: Tuesday is for learning, Thursday for practice, Saturday for building and Sunday for looking back.
const TUE = '2027-03-09';
const THU = '2027-03-11';
const SAT = '2027-03-13';
const SUN = '2027-03-14';

describe('what the playbook holds', () => {
  it('gives every step in a module its own key', () => {
    for (const m of book.modules) {
      const keys = stepsOf(m).map((s) => s.key);
      expect(new Set(keys).size, m.label).toBe(keys.length);
      expect(keys.every((key) => /^\S+$/.test(key)), m.label).toBe(true);
    }
  });
  it('reads words without their markup', () => {
    expect(plain(['Use ', ['code', '<h1>'], ', then ', ['b', ['one ', ['i', 'more']]], '.'])).toBe('Use <h1>, then one more.');
  });
  it('starts a sentence with a capital, and leaves file names alone', () => {
    expect(upper('you can do it')).toBe('You can do it');
    expect(upper([['b', 'you'], ' can'])).toEqual([['b', 'you'], ' can']);
    expect(['the daily loop', 'run_all.sh', 'src/a.py · checks', 'setup'].map((file) => fileOf({ file }))).toEqual(['The daily loop', 'run_all.sh', 'src/a.py · checks', 'Setup']);
  });
  it('finds a word wherever it is, with names first', () => {
    const found = find('contrast');
    expect(found[0]!.name).toBe('Contrast before color');
    expect(found.some((f) => f.kind === 'exercise')).toBe(true);
    expect(find('')).toEqual([]);
    expect(find('zzzz')).toEqual([]);
  });
});

describe('what to read next', () => {
  it('starts with the first module', () => expect(reading(all())).toBe(m1));
  it('goes on with what you started', () => expect(reading(all([row('m2', { steps: ['i1'] })]))).toBe(m2));
  it('opens the next module while practice waits', () => expect(reading(all([row('m1', { steps: readAll() })]))).toBe(m2));
  it('holds at a module the rest builds on', () => {
    const now = all([row('m1', { steps: every(), first: '2027-02-01' }), row('m2', { steps: readAll(m2) })]);
    expect(reading(now)).toBeUndefined();
    expect(reading(all([...now.rows.slice(0, 1), row('m2', { steps: every(m2), first: '2027-03-01' })]))).toBe(m3);
  });
  it('takes your list of courses into account', () => {
    expect(reading(all([], [course('M01 · First pages', DONE), course('M02 · Colors and layout', NOW)]))).toBe(m2);
    // "M1" is not "M01", and another list may hold other things.
    expect(reading(all([], [course('M010 · Something else', DONE)]))).toBe(m1);
  });
  it('counts the deeper part on its own', () => {
    const now = all([row('m1', { steps: every(m1, true) })]);
    expect(progress(now, m1).done).toBe(0);
    expect(progress(now, m1, true)).toEqual({ all: 3, done: 3 });
  });
});

describe('the day decides what comes first', () => {
  const now = all([row('m1', { steps: ['i1'] })]);
  it('learning on most days', () => expect(what(now, TUE)).toEqual(['learn M01', 'practice M01']));
  it('practice on Thursday and Saturday', () => {
    expect(what(now, THU)).toEqual(['practice M01', 'learn M01']);
    expect(what(now, SAT)).toEqual(['practice M01', 'learn M01']);
  });
  it('but never before you read something', () => expect(what(all([], [course('M01 · First pages', NOW)]), SAT)).toEqual(['learn M01', 'practice M01']));
  it('the log on Sunday, until it is written', () => {
    expect(what(now, SUN)[0]).toBe('log');
    expect(what(all([...now.rows, row('2027-03-08', { words: 'Learned:\nA lot' })]), SUN)).not.toContain('log');
  });
  it('finishing what is all ticked goes first', () => expect(what(all([row('m1', { steps: every() })]), TUE)[0]).toBe('finish M01'));
  it('a review that waited goes before new things, and a fresh one after', () => {
    expect(what(all([row('m1', { steps: every(), first: '2027-03-02' })]), TUE)).toEqual(['learn M02', 'review M01', 'deeper M01']);
    expect(what(all([row('m1', { steps: every(), first: '2027-02-27' })]), TUE)).toEqual(['review M01', 'learn M02', 'deeper M01']);
  });
  it('nothing is left once everything is done', () => {
    const rows = book.modules.map((m) => row(m.id, { steps: [...every(m), ...every(m, true)], first: '2026-01-01', reviews: ['2026-01-08', '2026-02-01', '2026-04-01'] }));
    expect(what(all(rows), TUE)).toEqual([]);
  });
});

describe('reviews', () => {
  const first = '2027-03-01';
  it('come after a week, a month and three months', () => {
    expect(dueOn(row('m1', { first }))).toBe('2027-03-08');
    expect(dueOn(row('m1', { first, reviews: ['2027-03-08', '', ''] }))).toBe('2027-03-31');
    expect(dueOn(row('m1', { first, reviews: ['2027-03-08', '2027-03-31', ''] }))).toBe('2027-05-30');
    expect(dueOn(row('m1', { first, reviews: ['2027-03-08', '2027-03-31', '2027-05-30'] }))).toBe('');
  });
  it('leave a week in between when one was late', () => expect(dueOn(row('m1', { first, reviews: ['2027-03-29', '', ''] }))).toBe('2027-04-05'));
  it('don’t come for a module that isn’t finished', () => {
    expect(dueOn(row('m1'))).toBe('');
    expect(reviews(all([row('m1', { steps: every() })]))).toEqual([]);
  });
  it('ask all questions, and other ideas each time', () => {
    const keys = (nth: number) => reviewSteps(all([row('m2', { first })]), { module: m2, nth }).map((s) => s.key);
    expect(keys(1)).toEqual(['q1', 'q2', 'i1', 'i2', 'i3']);
    expect(keys(2)).toEqual(['q1', 'q2', 'i4', 'i5', 'i1']);
  });
  it('a quiz asks only what you have read', () => {
    expect(quizable(all())).toEqual([]);
    expect(quizable(all([row('m1', { steps: ['i2', 'q1', 'c1'] })])).map((x) => x.step.key)).toEqual(['i2', 'q1']);
  });
});

describe('the week', () => {
  const log = { learned: 'Boxes\n\nand margins', built: '', stuck: 'Flex', mistake: '', byHand: '', goal: 'Finish the menu' };
  it('keeps the log as words you can read in Notion, and gets it back', () => {
    expect(writeLog(log)).toBe('Learned:\nBoxes\n\nand margins\n\nStuck on:\nFlex\n\nGoal for next week:\nFinish the menu');
    expect(readLog(writeLog(log))).toEqual(log);
    expect(writeLog(readLog(''))).toBe('');
  });
  it('shows last week’s goal this week', () => {
    const now = all([row('2027-03-01', { words: writeLog(log) })]);
    expect(goal(now, TUE)).toBe('Finish the menu');
    expect(goal(now, '2027-03-16')).toBe('');
  });
  it('knows which parts are done', () => expect(weekDone(all([row('2027-03-08', { steps: ['learn', 'habit'] })]), SUN).filter((p) => p.done).map((p) => p.name)).toEqual(['Learn']));
});

describe('saving', () => {
  let data: typeof import('../blocks/playbook/src/data');
  const item = (id: string, values: Record<string, unknown>) => ({ page: { target: { pageId: id } }, data: { getPropertyByKey: (key: string) => values[key] } });
  const words = (plainText: string) => ({ type: 'rich_text', richText: [{ plainText }] });
  const flush = () => new Promise((go) => setTimeout(go));
  const said = (p: any) => p.richText.map((t: any) => t.plainText).join('');
  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-10T13:00:00+08:00') });
    notion.created.length = notion.updated.length = 0;
    data = await import('../blocks/playbook/src/data');
    data.watch(() => {});
    notion.push.progress!({ status: 'success', items: [] });
    notion.push.modules!({ status: 'success', items: [item('c1', { name: { type: 'title', title: [{ plainText: 'M01 · First pages' }] }, status: { type: 'select', select: { name: 'Planned' } } })] });
  });

  it('makes one row for a module, one for the week, and starts the course', async () => {
    void data.tick(m1, ['i1'], true, 'learn');
    await flush();
    const [first] = notion.created;
    expect(first!.properties.name.title[0].plainText).toBe('M01 · First pages');
    expect([said(first!.properties.key), first!.properties.kind.select.name, said(first!.properties.steps)]).toEqual(['m1', 'Module', 'i1']);
    expect(first!.properties.done.number).toBeCloseTo(1 / every().length);
    first!.answer({ status: 'success', page: { target: { pageId: 'new1' } } });
    await flush();
    expect(said(notion.created[1]!.properties.key)).toBe('2027-03-08');
    expect(said(notion.created[1]!.properties.steps)).toBe('learn');
    expect(notion.updated[0]!.id).toBe('c1');
    expect(JSON.stringify(notion.updated[0]!.args)).toContain('In Progress');
  });
  it('puts quick ticks into the same row', async () => {
    void data.tick(m1, ['i1'], true);
    void data.tick(m1, ['i2', 'i3'], true);
    await flush();
    expect(notion.created).toHaveLength(1);
    notion.created[0]!.answer({ status: 'success', page: { target: { pageId: 'new1' } } });
    await flush();
    expect(notion.created).toHaveLength(1);
    const later = notion.updated.find((u) => u.id === 'new1')!;
    expect(JSON.stringify(later.args)).toContain('i1 i2 i3');
  });
  it('takes a tick back when it can’t be saved', async () => {
    const saved = data.tickPlan('cp-1', true);
    expect(data.all().rows[0]).toMatchObject({ key: PLAN, steps: ['cp-1'] });
    await flush();
    notion.created[0]!.answer({ status: 'error', error: { code: 'internal_error', message: 'No', isRetryable: true } });
    await expect(saved).rejects.toThrow();
    expect(data.all().rows).toEqual([]);
  });
  it('leaves rows alone that someone else put in the list', () => {
    notion.push.progress!({ status: 'success', items: [item('x', { name: { type: 'title', title: [{ plainText: 'A note of mine' }] } }), item('y', { key: words('m1'), steps: words(' i1  i2 ') })] });
    expect(data.all().rows.map((r) => r.steps)).toEqual([['i1', 'i2']]);
  });
  it('cuts a long log into pieces Notion takes', async () => {
    void data.saveLog('word '.repeat(900).trim(), 6);
    await flush();
    const { log, hours, steps } = notion.created[0]!.properties;
    expect(log.richText.every((t: any) => t.plainText.length <= 2000)).toBe(true);
    expect(said(log)).toHaveLength(4499);
    expect([hours.number, said(steps)]).toEqual([6, 'review']);
  });
});
