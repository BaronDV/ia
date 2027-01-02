import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deadlines, due, dueOn, goal, goalSet, grouped, guess, passed, readLog, thisWeek, toClose, unsorted, whenDue, writeLog, type Note, type Task } from '../blocks/brain/src/rules';
import { pieces } from '../src/pieces';

process.env.TZ = 'Asia/Manila';

/** A stand-in for Notion: rows are pushed, and saves are answered, by hand. */
const notion = vi.hoisted(() => ({
  push: {} as Record<string, (snapshot: unknown) => void>,
  created: [] as { properties: Record<string, any>; answer: (result: unknown) => void }[],
  updated: [] as { id: string; args: any; answer: (result: unknown) => void }[],
}));
vi.mock('@notionhq/custom-blocks/navigation', () => ({ openPage: vi.fn() }));
vi.mock('@notionhq/custom-blocks/data-sources', () => ({
  NotionDataSource: {
    fromKey: (key: string) => ({
      createQuery: () => ({ subscribe: ({ onSnapshot }: any) => ((notion.push[key] = onSnapshot), () => {}) }),
      page: (id: string) => ({ updateByKey: (args: any) => new Promise((answer) => notion.updated.push({ id, args, answer })) }),
    }),
  },
}));
vi.mock('@notionhq/custom-blocks/pages', () => ({
  NotionPage: {},
  createPage: ({ properties }: any) => new Promise((answer) => notion.created.push({ properties, answer })),
}));

const note = (name: string, values: Partial<Note> = {}): Note => ({
  id: name, name, type: 'Session', status: 'Processed', area: '', program: '', topics: ['t'], courses: [], cut: false, words: '', questions: '', source: '', reviews: [false, false, false], made: '2027-03-03T02:00:00Z', template: false, ...values,
});
const idea = (name: string, values: Partial<Note> = {}) => note(name, { type: 'Concept', words: 'Because.', ...values });
const names = (notes: Note[]) => notes.map((n) => n.name);

describe('remembering', () => {
  it('asks a week, a month and three months after it was written', () => {
    const at = (...reviews: Note['reviews']) => dueOn(idea('q', { reviews }));
    expect(at(false, false, false)).toBe('2027-03-10');
    expect(at(true, false, false)).toBe('2027-04-02');
    expect(at(true, true, false)).toBe('2027-06-01');
    expect(at(true, true, true)).toBe('');
    expect(dueOn(note('Lecture'))).toBe('');
  });
  it('is due from the morning of that day, and not before', () => {
    expect(due([idea('q')], '2027-03-09')).toEqual([]);
    expect(names(due([idea('q')], '2027-03-10'))).toEqual(['q']);
  });
  it('counts a note from after midnight as the day before, until 4', () => {
    expect(dueOn(idea('q', { made: '2027-03-04T03:59:00+08:00' }))).toBe('2027-03-10');
    expect(dueOn(idea('q', { made: '2027-03-04T04:00:00+08:00' }))).toBe('2027-03-11');
  });
  it('leaves out templates, archived notes and blank ones, and starts with the oldest', () => {
    const all = [idea('new'), idea('old', { made: '2027-02-01T02:00:00Z' }), idea('template', { template: true }), idea('gone', { status: 'Archived' }), idea('')];
    expect(names(due(all, '2027-03-20'))).toEqual(['old', 'new']);
  });
  it('passes one review at a time', () => {
    expect(passed(idea('q'))).toEqual([true, false, false]);
    expect(passed(idea('q', { reviews: [true, false, false] }))).toEqual([true, true, false]);
    // Someone ticked the second one first in Notion.
    expect(passed(idea('q', { reviews: [false, true, false] }))).toEqual([true, true, false]);
    expect(passed(idea('q', { reviews: [true, true, true] }))).toEqual([true, true, true]);
  });
});

describe('sorting', () => {
  it('asks about notes in the inbox or without a status', () => {
    const all = [note('done'), note('new', { status: 'Inbox' }), note('bare', { status: '' }), note('log', { status: '', type: 'Weekly Log' }), note('gone', { status: 'Archived' }), note('template', { status: 'Inbox', template: true })];
    expect(names(unsorted(all))).toEqual(['new', 'bare']);
  });
  it('suggests the topics of its course, and ones its words mention', () => {
    const topics = [{ id: '1', name: 'Databases', area: '' }, { id: '2', name: 'R', area: '' }, { id: '3', name: 'Writing', area: '' }];
    const course = { id: 'c', name: 'Course', type: '', status: '', area: '', program: '', topics: ['1'] };
    expect(guess(note('Lecture', { topics: [], courses: ['c'] }), topics, [course])).toEqual(['1']);
    expect(guess(note('Better writing, every day', { topics: [] }), topics, [])).toEqual(['3']);
    expect(guess(note('Great lecture', { topics: [] }), topics, [])).toEqual([]);
    expect(guess(note('Writing about databases', { topics: ['2'] }), topics, [course])).toEqual(['2']);
  });
});

describe('looking back', () => {
  const wednesday = '2027-03-10';
  const sunday = '2027-03-14';
  const log = (g: string, made = '2027-03-14T02:00:00Z') => note('Week of 2027-03-08', { type: 'Weekly Log', words: writeLog({ learned: '', stuck: 'x', mistake: '', goal: g }), made });
  it('comes up on Sunday, until the week has a goal', () => {
    expect(toClose([], sunday)).toBe(sunday);
    expect(toClose([log('')], sunday)).toBe(sunday);
    expect(toClose([log('Rest')], sunday)).toBe('');
    expect(toClose([], sunday, new Set(['Week of 2027-03-08']))).toBe('');
    expect(toClose([], wednesday)).toBe('');
  });
  it('waits one more day when Sunday was missed', () => {
    expect(toClose([], '2027-03-15')).toBe(sunday);
    expect(toClose([log('Rest')], '2027-03-15')).toBe('');
    expect(toClose([], '2027-03-16')).toBe('');
  });
  it('keeps the goal in view for one week', () => {
    expect(goalSet([log('Rest')], sunday)).toBe('Rest');
    expect(goal([log('Rest')], '2027-03-15')).toBe('Rest');
    expect(goal([log('Rest')], '2027-03-22')).toBe('');
  });
  it('a week is Monday to today, without its log', () => {
    const all = [note('Sunday', { made: '2027-03-07T12:00:00Z' }), note('Monday', { made: '2027-03-08T01:00:00Z' }), note('log', { type: 'Weekly Log', made: '2027-03-09T01:00:00Z' })];
    expect(names(thisWeek(all, wednesday))).toEqual(['Monday']);
  });
});

describe('tasks', () => {
  const wednesday = '2027-03-10';
  const task = (name: string, due = '', values: Partial<Task> = {}): Task => ({ id: name, name, status: 'To Do', due, made: '2027-03-01T02:00:00Z', ...values });
  const groups = (...all: Task[]) => Object.fromEntries(Object.entries(grouped(all, wednesday)).map(([group, list]) => [group, list.map((t) => t.name)]));
  it('go under today when they slipped, and a week ahead', () => {
    expect(groups(task('now', '2027-03-10'), task('slipped', '2027-02-01'), task('week', '2027-03-17'), task('far', '2027-03-18'), task('whenever'))).toEqual({ today: ['slipped', 'now'], soon: ['week'], waiting: [], later: ['far', 'whenever'] });
  });
  it('wait in their own group, whatever their day is', () => {
    expect(groups(task('late', '2027-03-01', { status: 'Waiting' }), task('going', '', { status: 'In Progress' }))).toMatchObject({ today: [], waiting: ['late'], later: ['going'] });
  });
  it('stay where they were once ticked, and leave when removed', () => {
    expect(groups(task('a', '', { status: 'Done', was: 'Waiting' }), task('b', '2027-03-10', { status: 'Done', was: 'To Do' }), task('c', '', { status: 'Archived' }), task(''))).toEqual({ today: ['b'], soon: [], waiting: ['a'], later: [] });
  });
  it('the first one written comes first on the same day', () => {
    expect(groups(task('second', '2027-03-10', { made: '2027-03-02T02:00:00Z' }), task('first', '2027-03-10')).today).toEqual(['first', 'second']);
  });
  it('say their day in words', () => {
    const days = ['2027-03-10', '', '2027-03-09', '2027-03-08', '2027-03-04', '2027-03-03', '2027-03-11', '2027-03-16', '2027-03-17'];
    expect(days.map((day) => whenDue(day, wednesday))).toEqual(['', '', 'From yesterday', 'From Monday', 'From Thursday', 'From Mar 3', 'Tomorrow', 'Tuesday', 'Mar 17']);
  });
  it('projects with a day are deadlines, until they are done', () => {
    const project = (name: string, due: string, status = 'Planned') => ({ id: name, name, due, status });
    expect(deadlines([project('b', '2027-04-01'), project('a', '2027-03-01', 'In Progress'), project('none', ''), project('done', '2027-03-02', 'Completed')]).map((p) => p.name)).toEqual(['a', 'b']);
  });
});

it('reads a log back as it was written, even after changes in Notion', () => {
  const log = { learned: '• One\n• Two', stuck: 'Two\n\nparagraphs', mistake: '', goal: 'Rest' };
  expect(readLog(writeLog(log))).toEqual(log);
  expect(readLog('Something I typed myself')).toEqual({ learned: '', stuck: '', mistake: '', goal: '' });
});
it('cuts a long text into pieces, and never an emoji in two', () => {
  expect(pieces('ab😀c', 3)).toEqual(['ab', '😀c']);
  expect(pieces('')).toEqual([]);
});

/* ---------- Saving ---------- */
const row = (id: string, props: Record<string, any> = {}) => ({
  page: { target: { pageId: id } },
  data: { createdTime: '2027-03-09T02:00:00Z', getPropertyByKey: (key: string) => props[key] ?? (key === 'name' ? { type: 'title', title: [{ plainText: id }] } : null) },
});
const pick = (name: string) => ({ type: 'select', select: { name } });
const links = (ids: string[], more = {}) => ({ type: 'relation', relation: ids.map((id) => ({ id })), ...more });
const ok = (items: unknown[]) => ({ status: 'success', items, hasMore: false });
const made = (id: string) => ({ status: 'success', page: { target: { pageId: id } } });
const saved = { status: 'success' };
const refused = { status: 'error', error: { code: 'permission_denied', message: '' } };
const tick = () => vi.advanceTimersByTimeAsync(0);
const ids = (value: any) => value.relation.map((r: any) => r.id);

describe('saving', () => {
  let data: typeof import('../blocks/brain/src/data');
  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers({ now: new Date('2027-03-10T21:00:00+08:00') });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    notion.created.length = notion.updated.length = 0;
    data = await import('../blocks/brain/src/data');
    data.watch(() => {});
    notion.push.topics!(ok([row('t1', { area: pick('Career') }), row('t2')]));
    notion.push.courses!(ok([row('c1', { status: pick('In Progress'), area: pick('Career'), program: pick('Independent'), topics: links(['t1']) }), row('Template', { template: { type: 'checkbox', checkbox: true } })]));
    notion.push.notes!(ok([row('a', { topics: links(['t1']), status: pick('Inbox') }), row('cut', { topics: links(['t1'], { hasMore: true }) })]));
  });
  const a = () => data.findNote('a')!;

  it('gives a new note everything its course has', async () => {
    const [course, ...others] = data.courses();
    expect(others).toEqual([]);
    void data.newNote(course);
    await tick();
    const sent = notion.created[0]!.properties;
    expect(sent.name).toBeUndefined();
    expect([sent.status, sent.area, sent.program].map((p) => p.select.name)).toEqual(['Inbox', 'Career', 'Independent']);
    expect([ids(sent.topics), ids(sent.courses)]).toEqual([['t1'], ['c1']]);
    expect(sent.type).toBeUndefined();
  });
  it('keeps the topics it had when one is added, and never touches a list Notion cut short', async () => {
    void data.sortNote(a(), 'Session', ['t1', 't2']);
    void data.sortNote(data.findNote('cut')!, 'Session', ['t2']);
    await tick();
    notion.updated[0]!.answer(saved);
    await tick();
    expect(ids(notion.updated[0]!.args.properties.topics)).toEqual(['t1', 't2']);
    expect(Object.keys(notion.updated[1]!.args.properties).sort()).toEqual(['status', 'type']);
  });
  it('sends only what changed', async () => {
    void data.sortNote(a(), 'Session', ['t1']);
    await tick();
    expect(Object.keys(notion.updated[0]!.args.properties).sort()).toEqual(['area', 'status', 'type']);
    await data.change(data.findNote('cut')!, { name: 'cut' });
    expect(notion.updated.length).toBe(1);
  });
  it('changing your mind about a card passes one review at most', async () => {
    const shown = a();
    void data.answer(shown, true);
    void data.answer(shown, true);
    expect(a().reviews).toEqual([true, false, false]);
    void data.answer(shown, false);
    expect(a().reviews).toEqual([false, false, false]);
    await tick();
    notion.updated[0]!.answer(saved);
    await tick();
    expect(notion.updated.map((u) => u.args.properties)).toEqual([{ review1: { type: 'checkbox', checkbox: true } }, { review1: { type: 'checkbox', checkbox: false } }]);
  });
  it('keeps one log a week, however fast it is written', async () => {
    const log = { learned: '', stuck: 'x', mistake: '', goal: '' };
    void data.saveLog(log, '2027-03-14');
    void data.saveLog({ ...log, goal: 'Rest' }, '2027-03-14');
    await tick();
    notion.created[0]!.answer(made('log'));
    await tick();
    expect(notion.created.length).toBe(1);
    expect(notion.created[0]!.properties.name.title[0].plainText).toBe('Week of 2027-03-08');
    expect(notion.updated.map((u) => u.id)).toEqual(['log']);
    notion.updated[0]!.answer(saved);
    await tick();
    expect(data.notes().filter((n) => n.type === 'Weekly Log').length).toBe(1);
  });
  it('splits long answers, because Notion takes 2,000 characters at a time', async () => {
    void data.change(a(), { words: 'x'.repeat(4500) });
    await tick();
    expect(notion.updated[0]!.args.properties.words.richText.map((t: any) => t.plainText.length)).toEqual([2000, 2000, 500]);
  });
  it('goes back to how it was when a save is refused', async () => {
    const change = data.newNote();
    expect(data.notes().length).toBe(3);
    await tick();
    notion.created[0]!.answer(refused);
    await expect(change).rejects.toThrow('edit access');
    expect(data.notes().length).toBe(2);
    const sorting = data.sortNote(a(), 'Session', ['t2']);
    await tick();
    notion.updated[0]!.answer(refused);
    await expect(sorting).rejects.toThrow();
    expect(a()).toMatchObject({ status: 'Inbox', topics: ['t1'] });
  });
  it('a course only changes its status, and can be put back', async () => {
    const [course] = data.courses();
    void data.setCourse(course!, 'Completed');
    expect(data.courses()[0]!.status).toBe('Completed');
    await tick();
    expect(notion.updated[0]!.args.properties).toEqual({ status: pick('Completed') });
  });

  const due = (day: string) => ({ type: 'date', date: { start: day } });
  const send = (...rows: unknown[]) => notion.push.tasks!(ok(rows));
  const shown = () => data.tasks().map((t) => `${t.name} ${t.status}${t.was ? ` (${t.was})` : ''}`);
  it('a ticked task stays in view after Notion stops sending it, and can be unticked', async () => {
    send(row('call', { status: pick('Waiting'), due: due('2027-03-10') }), row('pay', { status: pick('To Do') }));
    void data.changeTask(data.tasks()[0]!, { status: 'Done' });
    expect(shown()).toEqual(['call Done (Waiting)', 'pay To Do']);
    await tick();
    expect(notion.updated[0]!.args.properties).toEqual({ status: pick('Done') });
    notion.updated[0]!.answer(saved);
    await tick();
    send(row('pay', { status: pick('To Do') }));
    expect(shown()).toEqual(['pay To Do', 'call Done (Waiting)']);
    void data.changeTask(data.tasks()[1]!, { status: 'Waiting' });
    expect(shown()).toEqual(['pay To Do', 'call Waiting']);
    await tick();
    notion.updated[1]!.answer(saved);
    await tick();
    send(row('call', { status: pick('Waiting') }), row('pay', { status: pick('To Do') }));
    expect(shown()).toEqual(['call Waiting', 'pay To Do']);
  });
  it('a tick that is refused goes back, also for a task Notion no longer sends', async () => {
    send(row('call', { status: pick('To Do') }));
    const first = data.changeTask(data.tasks()[0]!, { status: 'Done' });
    await tick();
    notion.updated[0]!.answer(refused);
    await expect(first).rejects.toThrow('edit access');
    expect(shown()).toEqual(['call To Do']);
    void data.changeTask(data.tasks()[0]!, { status: 'Done' });
    await tick();
    notion.updated[1]!.answer(saved);
    await tick();
    send();
    const back = data.changeTask(data.tasks()[0]!, { status: 'To Do' });
    await tick();
    notion.updated[2]!.answer(refused);
    await expect(back).rejects.toThrow();
    expect(shown()).toEqual(['call Done (To Do)']);
  });
  it('a new task can be ticked before it is saved, and is never there twice', async () => {
    send();
    void data.addTask('Buy milk', '2027-03-10');
    void data.changeTask(data.tasks()[0]!, { status: 'Done' });
    expect(shown()).toEqual(['Buy milk Done (To Do)']);
    await tick();
    expect(notion.created[0]!.properties).toEqual({ name: { type: 'title', title: [{ plainText: 'Buy milk' }] }, status: pick('To Do'), due: due('2027-03-10') });
    notion.created[0]!.answer(made('milk'));
    await tick();
    expect(notion.updated.map((u) => u.id)).toEqual(['milk']);
    expect(shown().length).toBe(1);
    notion.updated[0]!.answer(saved);
    await tick();
    send();
    expect(shown()).toEqual(['Buy milk Done (To Do)']);
  });
  it('sends only what changed in a task, and can take its day away', async () => {
    send(row('call', { status: pick('To Do'), due: due('2027-03-10') }));
    await data.changeTask(data.tasks()[0]!, { name: 'call', due: '2027-03-10', status: 'To Do' });
    expect(notion.updated.length).toBe(0);
    void data.changeTask(data.tasks()[0]!, { name: 'call', due: '', status: 'Waiting' });
    await tick();
    expect(notion.updated[0]!.args.properties).toEqual({ due: { type: 'date', date: null }, status: pick('Waiting') });
  });
});
