/** What each note needs next. No screens and no saving here. */
import { add, lateDay, monday, nice } from '../../today/src/dates';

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

/* ---------- Explain ---------- */
/** Written as a question with an answer, so it works as a card. */
export const explained = (n: Note) => n.type === CONCEPT && !!n.words;
export const thisWeek = (notes: Note[], today: string) => live(notes).filter((n) => n.type !== LOG && n.name && madeOn(n) >= monday(today) && madeOn(n) <= today).sort(newest);
/** Sorted notes no concept came from yet. Class notes first. */
export function toExplain(notes: Note[]) {
  const used = new Set(concepts(notes).map((n) => n.source));
  const open = (type: string) => live(notes).filter((n) => n.type === type && n.status === SORTED && n.name && !used.has(n.name)).sort(newest);
  return [...open('Session'), ...open('Reference')];
}

/* ---------- The weekly log ---------- */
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

/* ---------- What to do next ---------- */
export type Step = 'remember' | 'sort' | 'explain' | 'sunday';
export type Todo = { step: Step; count: number };
/**
 * In the order that helps most. One concept a week is enough, so Explain goes away after that.
 * `later` holds what was put off just now. It stays due, and comes back the next time this opens.
 */
export function todo(notes: Note[], today: string, later = new Set<string>()): Todo[] {
  const all: Todo[] = [
    { step: 'remember', count: due(notes, today).filter((n) => !later.has(n.id)).length },
    { step: 'sort', count: unsorted(notes).length },
    { step: 'explain', count: thisWeek(notes, today).some(explained) ? 0 : toExplain(notes).length },
  ];
  const left = all.filter((t) => t.count);
  const sunday = monday(add(today, 1)) !== monday(today) && !later.has(logName(today)) && !goalSet(notes, today);
  return sunday ? [{ step: 'sunday', count: 1 }, ...left] : left;
}

/* ---------- Progress ---------- */
/** The four things that make a week. */
export const week = (notes: Note[], today: string) => [
  { name: 'Sort', done: !unsorted(notes).length },
  { name: 'Remember', done: !due(notes, today).length },
  { name: 'Explain', done: thisWeek(notes, today).some(explained) },
  { name: 'Look back', done: !!goalSet(notes, today) },
];
/** How many of a course's class notes have an idea in your own words. */
export function courseDone(notes: Note[], course: string) {
  const mine = live(notes).filter((n) => n.courses.includes(course) && n.type === 'Session' && n.name);
  const used = new Set(concepts(notes).map((n) => n.source));
  return { done: mine.filter((n) => used.has(n.name)).length, all: mine.length };
}
/** Reviews passed, out of three for each idea. */
export const topicDone = (notes: Note[], topic: string) => {
  const ideas = concepts(notes).filter((n) => n.topics.includes(topic));
  return { ideas: ideas.length, done: ideas.reduce((sum, n) => sum + n.reviews.filter(Boolean).length, 0), all: ideas.length * 3 };
};
/** Kinds of courses you go through one by one, like modules. */
export const series = (courses: Course[]) =>
  [...new Set(courses.map((c) => c.type))]
    .filter(Boolean)
    .map((type) => {
      const all = courses.filter((c) => c.type === type && [PLANNED, NOW, DONE].includes(c.status));
      return { type, all, begun: all.filter((c) => c.status !== PLANNED).length, done: all.filter((c) => c.status === DONE).length };
    })
    .filter((s) => s.all.length >= 4 && s.begun > 0 && s.begun < s.all.length);

/* ---------- Find ---------- */
/** Notes with every word somewhere in them. Ones with it in the title come first. */
export function search(notes: Note[], topics: Topic[], query: string) {
  const wanted = plain(query).split(' ').filter(Boolean);
  if (!wanted.length) return [];
  const names = new Map(topics.map((t) => [t.id, t.name]));
  const has = (text: string) => wanted.every((w) => plain(text).includes(w));
  const hits = live(notes).filter((n) => n.name && has([n.name, n.words, n.questions, ...n.topics.map((t) => names.get(t) ?? '')].join(' ')));
  return hits.sort((a, b) => Number(has(b.name)) - Number(has(a.name)) || newest(a, b));
}
export const about = (notes: Note[], topic: string) =>
  live(notes).filter((n) => n.name && n.type !== LOG && (topic ? n.topics.includes(topic) : !n.topics.length)).sort(newest);
export const inCourse = (notes: Note[], course: string) => live(notes).filter((n) => n.name && n.type !== LOG && n.courses.includes(course)).sort(newest);
export const recent = (notes: Note[]) => live(notes).filter((n) => n.name).sort(newest);

/** "today", "tomorrow", or the date. */
export const when = (day: string, today: string) => (day <= today ? 'today' : day === add(today, 1) ? 'tomorrow' : `on ${nice(day)}`);
