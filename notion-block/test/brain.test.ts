import { beforeEach, describe, expect, it, vi } from 'vitest';
import { concepts, due, dueOn, goal, guess, passed, readLog, search, thisWeek, toExplain, todo, unsorted, writeLog, type Note } from '../blocks/brain/src/rules';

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

describe('explaining', () => {
  it('offers class notes no idea came from yet, before references', () => {
    const all = [note('Used'), note('Fresh'), note('Sheet', { type: 'Reference', made: '2027-03-09T02:00:00Z' }), note('Inbox', { status: 'Inbox' }), idea('q', { source: 'Used' })];
    expect(names(toExplain(all))).toEqual(['Fresh', 'Sheet']);
  });
});

describe('what comes next', () => {
  const wednesday = '2027-03-10';
  const sunday = '2027-03-14';
  const steps = (notes: Note[], day = wednesday, later?: Set<string>) => todo(notes, day, later).map((t) => `${t.step} ${t.count}`);
  it('remembers first, then sorts, then explains', () => {
    const all = [idea('q'), note('new', { status: 'Inbox' }), note('Lecture')];
    expect(steps(all)).toEqual(['remember 1', 'sort 1', 'explain 1']);
    expect(steps(all, wednesday, new Set(['q']))).toEqual(['sort 1', 'explain 1']);
    expect(steps([])).toEqual([]);
  });
  it('asks for one idea a week', () => {
    const now = { made: '2027-03-09T02:00:00Z' };
    expect(steps([note('Lecture'), idea('q', now)])).toEqual([]);
    // Without an answer it isn't explained yet.
    expect(steps([note('Lecture'), idea('q', { ...now, words: '' })])).toEqual(['explain 1']);
  });
  it('starts with the week on Sundays, until it has a goal', () => {
    const log = (words: string) => note('Week of 2027-03-08', { type: 'Weekly Log', words, made: '2027-03-14T02:00:00Z' });
    const words = (g: string) => writeLog({ learned: '', stuck: 'x', mistake: '', goal: g });
    expect(steps([], sunday)).toEqual(['sunday 1']);
    expect(steps([log(words(''))], sunday)).toEqual(['sunday 1']);
    expect(steps([log(words('Rest'))], sunday)).toEqual([]);
    expect(steps([], sunday, new Set(['Week of 2027-03-08']))).toEqual([]);
    expect(goal([log(words('Rest'))], '2027-03-15')).toBe('Rest');
    expect(goal([log(words('Rest'))], '2027-03-22')).toBe('');
  });
  it('a week is Monday to today, without its log', () => {
    const all = [note('Sunday', { made: '2027-03-07T12:00:00Z' }), note('Monday', { made: '2027-03-08T01:00:00Z' }), note('log', { type: 'Weekly Log', made: '2027-03-09T01:00:00Z' })];
    expect(names(thisWeek(all, wednesday))).toEqual(['Monday']);
  });
});

it('reads a log back as it was written, even after changes in Notion', () => {
  const log = { learned: '• One\n• Two', stuck: 'Two\n\nparagraphs', mistake: '', goal: 'Rest' };
  expect(readLog(writeLog(log))).toEqual(log);
  expect(readLog('Something I typed myself')).toEqual({ learned: '', stuck: '', mistake: '', goal: '' });
});
it('finds notes by title, answer, question and topic, titles first', () => {
  const topics = [{ id: 't', name: 'Databases', area: '' }];
  const all = [note('Lecture', { questions: 'When is a join slow?' }), idea('Why index?', { words: 'So a join is quick', topics: [] }), note('Join types', { made: '2027-01-01T02:00:00Z' }), note('Join', { status: 'Archived' })];
  expect(names(search(all, topics, ' JOIN '))).toEqual(['Join types', 'Lecture', 'Why index?']);
  expect(names(search(all, topics, 'databases slow'))).toEqual(['Lecture']);
  expect(search(all, topics, ' ?! ')).toEqual([]);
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
    void data.capture('One thing', course);
    await tick();
    const sent = notion.created[0]!.properties;
    expect(sent.name.title).toEqual([{ plainText: 'One thing' }]);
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
  it('turns a sentence into a question and its answer', async () => {
    void data.makeCard(a(), 'Why?', 'a');
    expect(a()).toMatchObject({ name: 'Why?', words: 'a' });
    await tick();
    expect(notion.updated[0]!.args.properties).toEqual({ name: { type: 'title', title: [{ plainText: 'Why?' }] }, words: { type: 'rich_text', richText: [{ plainText: 'a' }] } });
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
    void data.saveLog(log);
    void data.saveLog({ ...log, goal: 'Rest' });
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
    const change = data.explainNote(a(), 'Why?', 'Because.');
    expect(concepts(data.notes()).map((n) => n.name)).toEqual(['Why?']);
    await tick();
    notion.created[0]!.answer(refused);
    await expect(change).rejects.toThrow('edit access');
    expect(concepts(data.notes())).toEqual([]);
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
});
