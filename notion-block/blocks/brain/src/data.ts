/** Live notes, topics and courses, and the saves that go back to them. */
import { NotionDataSource } from '@notionhq/custom-blocks/data-sources';
import type { DataSourceQueryItem } from '@notionhq/custom-blocks/data-sources';
import { openPage } from '@notionhq/custom-blocks/navigation';
import type { NotionPagePropertyWrites } from '@notionhq/custom-blocks/pages';
import { list } from '../../day/src/list';
import { explain, idOf, text, title } from '../../today/src/data';
import { lateDay } from '../../today/src/dates';
import { CONCEPT, GONE, INBOX, LOG, SORTED, logName, logOf, passed, writeLog, type Course, type Log, type Note, type Topic } from './rules';

let changed = () => {};
const tell = () => changed();
const noteList = list<Note>('notes', tell);
const courseList = list<Course>('courses', tell);

export const state = { topics: [] as Topic[], ready: new Set<string>(), problem: '' };
export const notes = noteList.rows;
export const findNote = noteList.find;
export const courses = courseList.rows;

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
function made(item: DataSourceQueryItem) {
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
            if (state.ready.size === 3) state.problem = '';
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
}

/* ---------- Saving ---------- */
const pick = (name: string) => ({ type: 'select' as const, select: { name } });
const link = (ids: string[]) => ({ type: 'relation' as const, relation: ids.map((id) => ({ id })) });
/** Notion takes up to 2,000 characters in one piece. */
const long = (value: string) => ({ type: 'rich_text' as const, richText: (value.match(/[^]{1,2000}/g) ?? []).map((plainText) => ({ plainText })) });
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

/** What a note gets from its course. */
const fromCourse = (c?: Course) => (c ? { courses: [c.id], topics: c.topics, ...(c.area && { area: c.area }), ...(c.program && { program: c.program }) } : {});
export const capture = (name: string, course?: Course) => create({ name, ...fromCourse(course) });
export const letGo = (n: Note) => change(n, { status: GONE });
export const putBack = (n: Note) => noteList.change(n.id, { status: n.status }, { status: pick(n.status || INBOX) });

export function sortNote(n: Note, type: string, topics: string[]) {
  const first = state.topics.find((t) => topics.includes(t.id));
  return change(n, { type, topics, status: SORTED, ...(!n.area && first?.area && { area: first.area }) });
}
/** Turns a sentence into a card: the question becomes its title, and the sentence the answer. */
export const makeCard = (n: Note, question: string, answer: string) => change(n, { name: question, words: answer });
export const explainNote = (n: Note, question: string, answer: string) =>
  create({ name: question, words: answer, type: CONCEPT, status: SORTED, source: n.name, topics: n.topics, courses: n.courses, ...(n.area && { area: n.area }), ...(n.program && { program: n.program }) });

/** Counted from how the card was when it was shown, so changing your mind never skips a review. */
export const answer = (shown: Note, knew: boolean) => change(findNote(shown.id) ?? shown, { reviews: knew ? passed(shown) : shown.reviews });

/** One log a week. Saving again changes the same one. */
export function saveLog(log: Log) {
  const before = logOf(notes(), lateDay());
  const values = { words: writeLog(log), questions: log.stuck.trim() };
  return before ? change(before, values) : create({ name: logName(lateDay()), type: LOG, status: SORTED, ...values });
}
export const setCourse = (c: Course, status: string) => courseList.change(c.id, { status }, { status: pick(status) });

export async function openNote(n: Note) {
  const result = await openPage(NotionDataSource.fromKey('notes').page(n.id), { mode: 'center_peek' });
  if (result.status === 'error') {
    console.error(`${result.error.code}: ${result.error.message}`);
    throw new Error("Notion can't open it from here. Find this note in Notion instead.");
  }
}
