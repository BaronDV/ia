/** Live notes, tasks, courses and projects, and the saves that go back to them. */
import { NotionDataSource } from '@notionhq/custom-blocks/data-sources';
import type { DataSourceQueryItem } from '@notionhq/custom-blocks/data-sources';
import { openPage } from '@notionhq/custom-blocks/navigation';
import { NotionPage, type NotionPagePropertyWrites } from '@notionhq/custom-blocks/pages';
import { list } from '../../day/src/list';
import { date, explain, idOf, onDay, text, title } from '../../today/src/data';
import { pieces } from '../../../src/pieces';
import { GONE, INBOX, LOG, OPEN, SORTED, TICKED, logName, logOf, passed, writeLog, type Course, type Log, type Note, type Project, type Task, type Topic } from './rules';

let changed = () => {};
const tell = () => changed();
const noteList = list<Note>('notes', tell);
const courseList = list<Course>('courses', tell);
const taskList = list<Task>('tasks', tell);
const SOURCES = 5;

export const state = { topics: [] as Topic[], projects: [] as Project[], ready: new Set<string>(), problem: '' };
export const opening = () => state.ready.size < SOURCES && !state.problem;
export const notes = noteList.rows;
export const findNote = noteList.find;
export const courses = courseList.rows;
/** Tasks changed since this opened. Notion only sends open ones, and a tick should stay in view and be easy to undo. */
const held = new Map<string, Task>();
/** The ones Notion sends right now. What it says about those is newer. */
let sent = new Set<string>();
export function tasks() {
  const kept = new Map<string, Task>();
  for (const t of held.values()) {
    const row = taskList.find(t.id);
    // One that never got saved is gone, and that has already been said.
    if (!sent.has(row?.id ?? t.id) && (row || !t.id.startsWith('new-'))) kept.set(row?.id ?? t.id, t);
  }
  return [...taskList.rows().filter((t) => !kept.has(t.id)).map((t) => (t.status === TICKED ? { ...t, was: held.get(t.id)?.was } : t)), ...kept.values()];
}

/* ---------- Reading ---------- */
const ticked = (item: DataSourceQueryItem, key: string) => {
  const p = item.data.getPropertyByKey(key);
  return p?.type === 'checkbox' && p.checkbox === true;
};
function links(item: DataSourceQueryItem, key: string) {
  const p = item.data.getPropertyByKey(key);
  if (p?.type !== 'relation') return { ids: [], cut: false };
  // Links this app may not see count as missing ones.
  if (p.restricted) return { ids: [], cut: true };
  return { ids: p.relation.map((r) => r.id), cut: p.hasMore === true };
}
export function made(item: DataSourceQueryItem) {
  const p = item.data.getPropertyByKey('created');
  return (p?.type === 'created_time' && p.createdTime) || item.data.createdTime || new Date().toISOString();
}
const toNote = (item: DataSourceQueryItem): Note => {
  const topics = links(item, 'topics');
  const from = links(item, 'courses');
  return {
    id: idOf(item),
    name: text(item, 'name').trim(),
    type: text(item, 'type'),
    status: text(item, 'status'),
    area: text(item, 'area'),
    program: text(item, 'program'),
    topics: topics.ids,
    courses: from.ids,
    cut: topics.cut || from.cut,
    words: text(item, 'words').trim(),
    questions: text(item, 'questions').trim(),
    source: text(item, 'source').trim(),
    reviews: [ticked(item, 'review1'), ticked(item, 'review2'), ticked(item, 'review3')],
    made: made(item),
    template: ticked(item, 'template'),
  };
};
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { numeric: true });

export function watch(onChange: () => void) {
  changed = onChange;
  const follow = (source: string, receive: (items: readonly DataSourceQueryItem[]) => void, options = {}) =>
    NotionDataSource.fromKey(source)
      .createQuery(options)
      .subscribe({
        limit: 999,
        onSnapshot(snapshot) {
          if (snapshot.status === 'error') state.problem = explain(snapshot.error);
          if (snapshot.status === 'success') {
            state.ready.add(source);
            if (state.ready.size === SOURCES) state.problem = '';
            receive(snapshot.items);
          }
          changed();
        },
      });
  // Newest first, so the 999 Notion sends at most are the ones that matter.
  follow('notes', (items) => noteList.receive(items.map(toNote)), { sorts: [{ key: 'created', direction: 'descending' }] });
  follow('topics', (items) => {
    state.topics = items.map((item) => ({ id: idOf(item), name: text(item, 'name').trim(), area: text(item, 'area') })).filter((t) => t.name).sort(byName);
  });
  follow('courses', (items) =>
    courseList.receive(
      items
        .filter((item) => text(item, 'name').trim() && !ticked(item, 'template'))
        .map((item) => ({ id: idOf(item), name: text(item, 'name').trim(), type: text(item, 'type'), status: text(item, 'status'), area: text(item, 'area'), program: text(item, 'program'), topics: links(item, 'topics').ids }))
        .sort(byName),
    ),
  );
  follow(
    'tasks',
    (items) => {
      const rows = items.map((item) => ({ id: idOf(item), name: text(item, 'name').trim(), status: text(item, 'status'), due: date(item, 'due'), made: item.data.createdTime ?? '' }));
      for (const t of rows) if (held.get(t.id) && held.get(t.id)!.status !== TICKED) held.delete(t.id);
      sent = new Set(rows.map((t) => t.id));
      taskList.receive(rows);
    },
    { filter: { and: [TICKED, GONE].map((name) => ({ key: 'status', select: { doesNotEqual: name } })) } },
  );
  follow('projects', (items) => {
    state.projects = items.filter((item) => text(item, 'name').trim() && !ticked(item, 'template')).map((item) => ({ id: idOf(item), name: text(item, 'name').trim(), status: text(item, 'status'), due: date(item, 'due') }));
  });
}

/* ---------- Saving ---------- */
export const pick = (name: string) => ({ type: 'select' as const, select: { name } });
const link = (ids: string[]) => ({ type: 'relation' as const, relation: ids.map((id) => ({ id })) });
export const long = (value: string) => ({ type: 'rich_text' as const, richText: pieces(value).map((plainText) => ({ plainText })) });
const tick = (checkbox: boolean) => ({ type: 'checkbox' as const, checkbox });
const REVIEW = ['review1', 'review2', 'review3'] as const;

type Values = Partial<Omit<Note, 'id' | 'cut' | 'made' | 'template'>>;
/** Only what differs is sent, so a change made in Notion meanwhile is never undone. */
function writes(values: Values, before?: Note) {
  const sent: NotionPagePropertyWrites = {};
  const differs = (key: keyof Values) => values[key] !== undefined && String(values[key]) !== String(before?.[key] ?? '');
  if (differs('name')) sent.name = title(values.name!);
  for (const key of ['type', 'status', 'area', 'program'] as const) if (differs(key) && values[key]) sent[key] = pick(values[key]);
  // A save replaces every link, so leave them alone when some are missing here.
  for (const key of ['topics', 'courses'] as const) if (differs(key) && !before?.cut) sent[key] = link(values[key]!);
  for (const key of ['words', 'questions', 'source'] as const) if (differs(key)) sent[key] = long(values[key]!);
  values.reviews?.forEach((on, i) => {
    if (on !== (before?.reviews[i] ?? false)) sent[REVIEW[i]!] = tick(on);
  });
  return sent;
}
const BLANK: Omit<Note, 'id' | 'name' | 'made'> = { type: '', status: INBOX, area: '', program: '', topics: [], courses: [], cut: false, words: '', questions: '', source: '', reviews: [false, false, false], template: false };
const create = (values: Values & { name: string }) => noteList.add({ ...BLANK, ...values, made: new Date().toISOString() }, writes({ status: INBOX, ...values }));
export function change(n: Note, values: Values) {
  const sent = writes(values, n);
  return Object.keys(sent).length ? noteList.change(n.id, values, sent) : Promise.resolve();
}

/** A new note in the inbox, with no title yet. From a course, it's linked to it already. */
export const newNote = (c?: Course) => create({ name: '', ...(c && { courses: [c.id], topics: c.topics, ...(c.area && { area: c.area }), ...(c.program && { program: c.program }) }) });
export const letGo = (n: Note) => change(n, { status: GONE });
export const putBack = (n: Note) => noteList.change(n.id, { status: n.status }, { status: pick(n.status || INBOX) });

export function sortNote(n: Note, type: string, topics: string[]) {
  const first = state.topics.find((t) => topics.includes(t.id));
  return change(n, { type, topics, status: SORTED, ...(!n.area && first?.area && { area: first.area }) });
}
/** Counted from how the card was when it was shown, so changing your mind never skips a review. */
export const answer = (shown: Note, knew: boolean) => change(findNote(shown.id) ?? shown, { reviews: knew ? passed(shown) : shown.reviews });

/** One log a week. Saving again changes the same one. */
export function saveLog(log: Log, day: string) {
  const before = logOf(notes(), day);
  const values = { words: writeLog(log), questions: log.stuck.trim() };
  return before ? change(before, values) : create({ name: logName(day), type: LOG, status: SORTED, ...values });
}
export const setCourse = (c: Course, status: string) => courseList.change(c.id, { status }, { status: pick(status) });

/* ---------- Tasks ---------- */
const day = (due: string) => (due ? onDay(due) : { type: 'date' as const, date: null });
export const addTask = (name: string, due: string, status = OPEN) => taskList.add({ name, due, status, made: new Date().toISOString() }, { name: title(name), status: pick(status), ...(due && { due: onDay(due) }) });
/** Only what differs is sent. */
export async function changeTask(t: Task, values: Partial<Pick<Task, 'name' | 'due' | 'status'>>) {
  const sent: NotionPagePropertyWrites = {};
  if (values.name !== undefined && values.name !== t.name) sent.name = title(values.name);
  if (values.due !== undefined && values.due !== t.due) sent.due = day(values.due);
  if (values.status !== undefined && values.status !== t.status) sent.status = pick(values.status);
  if (!Object.keys(sent).length) return;
  const before = held.get(t.id);
  const next = { ...t, ...values };
  if (values.status || before) held.set(t.id, { ...next, was: next.status === TICKED ? (t.status === TICKED ? t.was : t.status || OPEN) : undefined });
  try {
    await taskList.change(t.id, values, sent);
  } catch (error) {
    if (before) held.set(t.id, before);
    else held.delete(t.id);
    changed();
    throw error;
  }
}

/* ---------- Opening in Notion ---------- */
async function show(page: Parameters<typeof openPage>[0]) {
  const result = await openPage(page, { mode: 'center_peek' });
  if (result.status === 'error') {
    console.warn(`${result.error.code}: ${result.error.message}`);
    throw new Error("Notion can't open it from here. Find it in Notion instead.");
  }
}
export const openRow = (source: 'notes' | 'tasks' | 'courses' | 'projects', id: string) => show(NotionDataSource.fromKey(source).page(id));
export const openNote = (n: Pick<Note, 'id'>) => openRow('notes', n.id);
/** The Playbook, when its page is connected. */
export const playbook = async () => (await NotionPage.fromKey('playbook').get()).status === 'success';
export const openPlaybook = () => show(NotionPage.fromKey('playbook'));
