/** What needs you: tasks by day, notes to sort and ideas to review. No screens and no saving here. */
import { add, diff, lateDay, monday, nice } from '../../today/src/dates';

export type Note = {
  id: string;
  name: string;
  type: string;
  status: string;
  area: string;
  program: string;
  topics: string[];
  courses: string[];
  /** Notion sent only some of the links. Saving them again would lose the rest. */
  cut: boolean;
  /** The answer, or the text of a weekly log. */
  words: string;
  questions: string;
  source: string;
  reviews: [boolean, boolean, boolean];
  made: string;
  template: boolean;
};
export type Topic = { id: string; name: string; area: string };
export type Course = { id: string; name: string; type: string; status: string; area: string; program: string; topics: string[] };

/** The names these options have in the databases. */
export const CONCEPT = 'Concept';
export const LOG = 'Weekly Log';
export const TYPES = [CONCEPT, 'Session', 'How-to', 'Reference', 'Idea', 'Reflection'];
export const INBOX = 'Inbox';
export const SORTED = 'Processed';
export const GONE = 'Archived';
export const PLANNED = 'Planned';
export const NOW = 'In Progress';
export const DONE = 'Completed';
/** Days after a concept was written. The same as in the Next Review formula. */
export const WAITS = [7, 30, 90];

export const madeOn = (n: Note) => lateDay(Date.parse(n.made));
const newest = (a: Note, b: Note) => b.made.localeCompare(a.made);

export const live = (notes: Note[]) => notes.filter((n) => !n.template && n.status !== GONE);
export const concepts = (notes: Note[]) => live(notes).filter((n) => n.type === CONCEPT).sort(newest);

/* ---------- Sort ---------- */
/** The inbox. A sorted note may have no topic, when none of them fits. */
export const unsorted = (notes: Note[]) => live(notes).filter((n) => n.type !== LOG && (!n.status || n.status === INBOX)).sort(newest);

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Topics it has, or the ones its course has and its title mentions. */
export function guess(n: Note, topics: Topic[], courses: Course[]) {
  if (n.topics.length) return n.topics;
  const title = ` ${plain(`${n.name} ${n.words}`)} `;
  const from = courses.filter((c) => n.courses.includes(c.id)).flatMap((c) => c.topics);
  return topics.filter((t) => from.includes(t.id) || (plain(t.name) && title.includes(` ${plain(t.name)} `))).map((t) => t.id);
}

/* ---------- Remember ---------- */
/** Which review comes next, or -1 when all three are done. */
export const nextReview = (n: Note) => n.reviews.indexOf(false);
/** The day it comes back, or '' when it never does. */
export function dueOn(n: Note) {
  const i = nextReview(n);
  if (n.type !== CONCEPT || i < 0) return '';
  return add(madeOn(n), WAITS[i]!);
}
/** The reviews with one more passed. */
export const passed = (n: Note) => n.reviews.map((on, i) => on || i === nextReview(n)) as Note['reviews'];
export const due = (notes: Note[], today: string) =>
  concepts(notes)
    .filter((n) => n.name && dueOn(n) && dueOn(n) <= today)
    .sort((a, b) => dueOn(a).localeCompare(dueOn(b)));

/* ---------- Look back ---------- */
export const thisWeek = (notes: Note[], today: string) => live(notes).filter((n) => n.type !== LOG && n.name && madeOn(n) >= monday(today) && madeOn(n) <= today).sort(newest);
export const logName = (today: string) => `Week of ${monday(today)}`;
export const logOf = (notes: Note[], today: string) => live(notes).find((n) => n.type === LOG && n.name === logName(today));

const PARTS = { learned: 'Learned', stuck: 'Stuck on', mistake: 'Mistake, and the rule from it', goal: 'One goal for next week' };
export type Log = Record<keyof typeof PARTS, string>;
export const writeLog = (log: Log) =>
  (Object.keys(PARTS) as (keyof Log)[])
    .filter((key) => log[key].trim())
    .map((key) => `${PARTS[key]}\n${log[key].trim()}`)
    .join('\n\n');
export function readLog(text: string): Log {
  const log: Log = { learned: '', stuck: '', mistake: '', goal: '' };
  let into: keyof Log | null = null;
  for (const line of text.split('\n')) {
    const key = (Object.keys(PARTS) as (keyof Log)[]).find((k) => PARTS[k] === line.trim());
    if (key) into = key;
    else if (into) log[into] += `${line}\n`;
  }
  for (const key of Object.keys(log) as (keyof Log)[]) log[key] = log[key].trim();
  return log;
}
/** The goal for next week, in this week's log. */
export const goalSet = (notes: Note[], today: string) => readLog(logOf(notes, today)?.words ?? '').goal;
/** The goal for this week, in last week's log. */
export const goal = (notes: Note[], today: string) => goalSet(notes, add(monday(today), -7));

/** The day whose week is ready to look back on: today on a Sunday, or yesterday on a Monday if it was missed. */
export function toClose(notes: Note[], today: string, later = new Set<string>()) {
  const sunday = monday(add(today, 1)) !== monday(today) ? today : monday(today) === today ? add(today, -1) : '';
  return sunday && !later.has(logName(sunday)) && !goalSet(notes, sunday) ? sunday : '';
}

/* ---------- Tasks ---------- */
export type Task = { id: string; name: string; status: string; due: string; made: string; /** Its status before it was ticked. */ was?: string };
export const OPEN = 'To Do';
export const WAITING = 'Waiting';
export const TICKED = 'Done';
export type Group = 'today' | 'soon' | 'waiting' | 'later';
/** A task you ticked stays where it was. The oldest day comes first, and then the one you wrote first. */
export function grouped(tasks: Task[], today: string) {
  const all: Record<Group, Task[]> = { today: [], soon: [], waiting: [], later: [] };
  const order = (t: Task) => `${t.due || '9'} ${t.made}`;
  for (const t of [...tasks].sort((a, b) => order(a).localeCompare(order(b)))) {
    if (!t.name || t.status === GONE) continue;
    const waits = (t.status === TICKED ? t.was : t.status) === WAITING;
    all[waits ? 'waiting' : t.due && t.due <= today ? 'today' : t.due && t.due <= add(today, 7) ? 'soon' : 'later'].push(t);
  }
  return all;
}
/** "From Monday" when it slipped, then "Tomorrow", a weekday, and a date. Today needs no words. */
export function whenDue(due: string, today: string) {
  if (!due || due === today) return '';
  const days = diff(due, today);
  if (days < 0) return `From ${days === -1 ? 'yesterday' : nice(due, days > -7 ? { weekday: 'long' } : undefined)}`;
  return days === 1 ? 'Tomorrow' : nice(due, days < 7 ? { weekday: 'long' } : undefined);
}

/* ---------- Deadlines ---------- */
export type Project = { id: string; name: string; status: string; due: string };
export const deadlines = (projects: Project[]) => projects.filter((p) => p.due && ![DONE, GONE].includes(p.status)).sort((a, b) => a.due.localeCompare(b.due));
