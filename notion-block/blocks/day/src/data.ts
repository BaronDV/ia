/** The day's things and what was learned. Habits come from Today's own data. */
import { NotionDataSource } from '@notionhq/custom-blocks/data-sources';
import { date, explain, idOf, onDay, text, title, words } from '../../today/src/data';
import { add, diff, lateDay } from '../../today/src/dates';
import { list } from './list';

export type Task = { id: string; name: string; status: string; due: string };
/** `card` means it became a question with an answer, and the answer is what you wrote here. */
export type Note = { id: string; text: string; day: string; card: boolean };

export const day = () => lateDay();

/** The names these options have in the databases. */
export const OPEN = 'To Do';
export const DONE = 'Done';
export const GONE = 'Archived';
/** Marks the notes written here, so this never changes one written by hand. */
const SOURCE = 'My day';
/** Unfinished things older than this stay in Notion and aren't brought up again. */
const KEEP = 14;

let changed = () => {};
const tell = () => changed();
export const tasks = list<Task>('tasks', tell);
export const notes = list<Note>('notes', tell);
export const ready = { tasks: false, notes: false };
export const problem = { text: '' };

/* ---------- What to show ---------- */
const settled = (t: Task) => t.status === DONE || t.status === GONE;
export const things = () => tasks.rows().filter((t) => t.due === day() && t.status !== GONE);
export const leftOver = () =>
  tasks
    .rows()
    .filter((t) => t.due < day() && diff(day(), t.due) <= KEEP && !settled(t))
    .sort((a, b) => b.due.localeCompare(a.due));
export const unfinished = () => things().filter((t) => !settled(t));
export const learned = () => notes.rows().find((n) => n.day === day());
/** The last thing learned before today, for about a week. */
export const before = () =>
  notes
    .rows()
    .filter((n) => n.day < day() && diff(day(), n.day) <= 7)
    .sort((a, b) => b.day.localeCompare(a.day))[0];

/* ---------- Reading ---------- */
let stop = () => {};
/** Only the last two weeks to tomorrow, so call this again when the day changes. */
export function watchTasks() {
  stop();
  stop = NotionDataSource.fromKey('tasks')
    .createQuery({ filter: { and: [{ key: 'due', date: { onOrAfter: add(day(), -KEEP) } }, { key: 'due', date: { onOrBefore: add(day(), 2) } }] } })
    .subscribe({
      limit: 300,
      onSnapshot(snapshot) {
        if (snapshot.status === 'error') problem.text = explain(snapshot.error);
        if (snapshot.status === 'success') {
          problem.text = '';
          ready.tasks = true;
          tasks.receive(
            snapshot.items
              .filter((item) => text(item, 'name'))
              .sort((a, b) => (a.data.createdTime ?? '').localeCompare(b.data.createdTime ?? ''))
              .map((item) => ({ id: idOf(item), name: text(item, 'name'), status: text(item, 'status'), due: date(item, 'due') })),
          );
        }
        changed();
      },
    });
}
export function watch(onChange: () => void) {
  changed = onChange;
  watchTasks();
  NotionDataSource.fromKey('notes')
    .createQuery({ filter: { key: 'source', richText: { equals: SOURCE } }, sorts: [{ key: 'created', direction: 'descending' }] })
    .subscribe({
      limit: 30,
      onSnapshot(snapshot) {
        if (snapshot.status === 'error') problem.text = explain(snapshot.error);
        if (snapshot.status === 'success') {
          ready.notes = true;
          notes.receive(
            snapshot.items.map((item) => {
              const made = item.data.getPropertyByKey('created');
              const time = (made?.type === 'created_time' && made.createdTime) || item.data.createdTime;
              const words = text(item, 'words');
              return { id: idOf(item), text: words || text(item, 'name'), card: !!words, day: time ? lateDay(Date.parse(time)) : day() };
            }),
          );
        }
        changed();
      },
    });
}

/* ---------- Saving ---------- */
const pick = (name: string) => ({ type: 'select' as const, select: { name } });

export const addThing = (name: string) => tasks.add({ name, status: OPEN, due: day() }, { name: title(name), status: pick(OPEN), due: onDay(day()) });
export const setStatus = (t: Task, status: string) => tasks.change(t.id, { status }, { status: pick(status) });
export const rename = (t: Task, name: string) => tasks.change(t.id, { name }, { name: title(name) });
/** Moves it to a day, as something still to do. */
export const moveTo = (t: Task, due: string) => tasks.change(t.id, { due, status: OPEN }, { due: onDay(due), status: pick(OPEN) });
/** Puts back the day and status it had. */
export const putBack = (t: Task) => tasks.change(t.id, { due: t.due, status: t.status }, { due: onDay(t.due), status: pick(t.status || OPEN) });

/** One note a day. Saving again changes the same one. */
export function saveLearned(value: string) {
  const note = learned();
  if (!value || note?.text === value) return Promise.resolve();
  if (note) return notes.change(note.id, { text: value }, note.card ? { words: words(value) } : { name: title(value) });
  // As a concept it can come back for review, and the inbox is where new notes start.
  return notes.add({ text: value, day: day(), card: false }, { name: title(value), type: pick('Concept'), status: pick('Inbox'), source: words(SOURCE) });
}
