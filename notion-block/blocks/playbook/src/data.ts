/** Your progress and your list of courses, live, and the saves that go back to them. */
import { NotionDataSource } from '@notionhq/custom-blocks/data-sources';
import type { DataSourceQueryItem } from '@notionhq/custom-blocks/data-sources';
import { openExternalUrl, openPage } from '@notionhq/custom-blocks/navigation';
import type { NotionPagePropertyWrites } from '@notionhq/custom-blocks/pages';
import { list } from '../../day/src/list';
import { date, explain, idOf, onDay, text, title, words } from '../../today/src/data';
import { lateDay, monday, nice } from '../../today/src/dates';
import { book, stepsOf, type Exam, type Module } from './book';
import { questionsIn, rowKey, writeMarks, type Marks } from './marks';
import { DONE, NOW, PLAN, courseOf, has, progress, rowOf, type All, type Course, type Row } from './rules';

let changed = () => {};
const tell = () => changed();
const rows = list<Row>('progress', tell);
const courses = list<Course>('modules', tell);
export const state = { ready: new Set<string>(), problem: '' };
export const all = (): All => ({ rows: rows.rows(), courses: courses.rows() });

const number = (item: DataSourceQueryItem, key: string) => {
  const p = item.data.getPropertyByKey(key);
  return p?.type === 'number' ? (p.number ?? null) : null;
};
const toRow = (item: DataSourceQueryItem): Row => ({
  id: idOf(item),
  name: text(item, 'name'),
  key: text(item, 'key').trim(),
  steps: text(item, 'steps').split(/\s+/).filter(Boolean),
  first: date(item, 'first'),
  reviews: [date(item, 'review1'), date(item, 'review2'), date(item, 'review3')],
  hours: number(item, 'hours'),
  words: text(item, 'log'),
});
export function watch(onChange: () => void) {
  changed = onChange;
  const follow = (source: string, receive: (items: readonly DataSourceQueryItem[]) => void) =>
    NotionDataSource.fromKey(source)
      .createQuery({})
      .subscribe({
        limit: 999,
        onSnapshot(snapshot) {
          if (snapshot.status === 'error') state.problem = explain(snapshot.error);
          if (snapshot.status === 'success') {
            state.ready.add(source);
            if (state.ready.size === 2) state.problem = '';
            receive(snapshot.items);
          }
          changed();
        },
      });
  follow('progress', (items) => rows.receive(items.map(toRow).filter((r) => r.key)));
  follow('modules', (items) => courses.receive(items.map((item) => ({ id: idOf(item), name: text(item, 'name').trim(), status: text(item, 'status') }))));
}

/* ---------- Saving ---------- */
type Values = Partial<Omit<Row, 'id' | 'name' | 'key'>>;
/** Notion takes at most 2,000 characters in one piece. */
const long = (value: string) => ({ type: 'rich_text' as const, richText: (value.match(/[\s\S]{1,1900}/g) ?? []).map((plainText) => ({ plainText })) });
const day = (value: string) => (value ? onDay(value) : { type: 'date' as const, date: null });
function writes(values: Values, done?: number) {
  const sent: NotionPagePropertyWrites = {};
  if (values.steps) sent.steps = long(values.steps.join(' '));
  if (done !== undefined) sent.done = { type: 'number', number: done };
  if (values.first !== undefined) sent.first = day(values.first);
  values.reviews?.forEach((on, i) => (sent[`review${i + 1}`] = day(on)));
  if (values.hours !== undefined) sent.hours = { type: 'number', number: values.hours };
  if (values.words !== undefined) sent.log = long(values.words);
  return sent;
}
/** Changes the row with this key, or makes it. */
function save(key: string, name: string, kind: string, values: Values, done?: number) {
  const row = rowOf(all(), key);
  if (row) return rows.change(row.id, values, writes(values, done));
  const blank: Omit<Row, 'id'> = { name, key, steps: [], first: '', reviews: ['', '', ''], hours: null, words: '' };
  return rows.add({ ...blank, ...values }, { name: title(name), key: words(key), kind: { type: 'select', select: { name: kind } }, ...writes(values, done) });
}
const together = (all: Promise<unknown>[]) => Promise.all(all);
/** A tick also takes away the ! that says it's worth another look. */
const ticked = (key: string, steps: string[], on: boolean) => {
  const now = new Set(rowOf(all(), key)?.steps);
  for (const step of steps) on ? (now.add(step), now.delete(`!${step}`)) : now.delete(step);
  return [...now];
};

const saveWeek = (values: Values, on = monday(lateDay())) => save(on, `Week of ${nice(on, { month: 'long', day: 'numeric', year: 'numeric' })}`, 'Week', values);
export function tickWeek(step: string, on = true) {
  const week = monday(lateDay());
  if (!!rowOf(all(), week)?.steps.includes(step) === on) return Promise.resolve();
  return saveWeek({ steps: ticked(week, [step], on) });
}
export const tickPlan = (id: string, on: boolean) => save(PLAN, 'The plan', 'Plan', { steps: ticked(PLAN, [id], on) });

/** How you did in an exam's questions, and the one you're in the middle of. */
export const saveMarks = (exam: Exam, marks: Marks) => save(rowKey(exam), `${exam.name}, practice`, 'Plan', { steps: writeMarks(marks) }, marks.right.size / questionsIn(exam).length);

const saveModule = (m: Module, values: Values) => {
  const steps = values.steps ?? rowOf(all(), m.id)?.steps ?? [];
  const main = stepsOf(m).filter((s) => !s.deep);
  return save(m.id, `${m.label} · ${m.name}`, 'Module', values, main.filter((s) => steps.includes(s.id)).length / main.length);
};
/** Your list of courses says so too, and only for what you start or finish here. */
function setStatus(m: Module, status: string) {
  const course = courseOf(all(), m);
  if (!course || course.status === status) return Promise.resolve();
  return courses.change(course.id, { status }, { status: { type: 'select', select: { name: status } } });
}
/** Ticks things in a module, and the part of the week they belong to. */
export function tick(m: Module, keys: string[], on: boolean, part?: 'learn' | 'practice' | 'build') {
  const course = courseOf(all(), m);
  const saves: Promise<unknown>[] = [saveModule(m, { steps: ticked(m.id, keys, on) })];
  if (on && part) saves.push(tickWeek(part));
  if (on && course && course.status !== NOW && course.status !== DONE) saves.push(setStatus(m, NOW));
  return together(saves);
}
/** Remembers that you didn't know this one. */
export function miss(m: Module, id: string) {
  if (has(all(), m.id, `!${id}`)) return Promise.resolve();
  return saveModule(m, { steps: ticked(m.id, [`!${id}`], true) });
}
/** And that now you do. */
export function learned(m: Module, id: string) {
  const row = rowOf(all(), m.id);
  return row?.steps.includes(`!${id}`) ? saveModule(m, { steps: row.steps.filter((s) => s !== `!${id}`) }) : Promise.resolve();
}
export const finish = (m: Module) => together([saveModule(m, { first: lateDay() }), setStatus(m, DONE)]);
/** Back to where it was, with the reviews still to come. */
export const reopen = (m: Module) => together([saveModule(m, { first: '', reviews: ['', '', ''] }), setStatus(m, NOW)]);
export function reviewed(m: Module, nth: number) {
  const done = [...(rowOf(all(), m.id)?.reviews ?? ['', '', ''])] as Row['reviews'];
  done[nth - 1] = lateDay();
  return together([saveModule(m, { reviews: done }), tickWeek('review')]);
}
export const saveLog = (words: string, hours: number | null) => {
  const week = monday(lateDay());
  return saveWeek({ words, hours, ...(words && { steps: ticked(week, ['review'], true) }) });
};
/** How far along the whole playbook is, from 0 to 1. */
export const share = () => {
  const sums = book.modules.map((m) => progress(all(), m));
  return sums.reduce((sum, p) => sum + p.done, 0) / sums.reduce((sum, p) => sum + p.all, 0);
};

/* ---------- Going elsewhere ---------- */
export const canOpen = (m: Module) => !!courseOf(all(), m);
export async function openNotes(m: Module) {
  const result = await openPage(NotionDataSource.fromKey('modules').page(courseOf(all(), m)!.id), { mode: 'center_peek' });
  if (result.status === 'success') return;
  console.warn(`${result.error.code}: ${result.error.message}`);
  throw new Error("Notion can't open it from here. Find this module in Notion instead.");
}
/** Notion asks first. Says false when it can't open this site at all. */
export async function openLink(url: string) {
  const result = await openExternalUrl(url);
  if (result.status === 'success' || result.error.code === 'user_decline' || result.error.code === 'pending_navigation') return true;
  console.warn(`${result.error.code}: ${result.error.message}`);
  return false;
}
