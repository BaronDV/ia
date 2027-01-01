/** What's done, what's next, and when something comes back. No screens and no Notion here. */
import { add, diff, monday } from '../../today/src/dates';
import { book, isReading, stepsOf, type Module, type Step } from './book';

/** One row of the progress list: a module, a week (its Monday), or the ticks of the plan. */
export type Row = {
  id: string;
  name: string;
  key: string;
  /** The keys of everything ticked. */
  steps: string[];
  /** The day the first pass was finished. Reviews count from here. */
  first: string;
  reviews: [string, string, string];
  hours: number | null;
  /** The Sunday log. */
  words: string;
};
/** A module's own row in your list of courses. */
export type Course = { id: string; name: string; status: string };
export const PLANNED = 'Planned';
export const NOW = 'In Progress';
export const DONE = 'Completed';
export const PLAN = 'plan';

export type All = { rows: Row[]; courses: Course[] };
export const rowOf = (all: All, key: string) => all.rows.find((r) => r.key === key);
export const courseOf = (all: All, m: Module) => all.courses.find((c) => c.name.startsWith(`${m.label} `));
export const has = (all: All, key: string, step: string) => !!rowOf(all, key)?.steps.includes(step);

/* ---------- Modules ---------- */
export const left = (all: All, m: Module, which: (s: Step) => boolean) => stepsOf(m).filter((s) => which(s) && !has(all, m.id, s.key));
const main = (s: Step) => !s.deep;
export const progress = (all: All, m: Module, deep = false) => {
  const steps = stepsOf(m).filter((s) => s.deep === deep);
  return { all: steps.length, done: steps.length - left(all, m, (s) => s.deep === deep).length };
};
export const finished = (all: All, m: Module) => !!rowOf(all, m.id)?.first || courseOf(all, m)?.status === DONE;
export const begun = (all: All, m: Module) => !finished(all, m) && (courseOf(all, m)?.status === NOW || !!rowOf(all, m.id)?.steps.length);
/** The module to read next. Nothing new opens while you hold at one that has to be really done first. */
export function reading(all: All): Module | undefined {
  const open = book.modules.filter((m) => !finished(all, m));
  const unread = (m: Module) => left(all, m, (s) => main(s) && isReading(s)).length > 0;
  const now = open.find((m) => begun(all, m) && unread(m));
  if (now || open.some((m) => begun(all, m) && m.gate)) return now;
  return open.find((m) => !begun(all, m));
}
/** What the plan had in mind for a day. */
export const planned = (day: string) => book.modules.filter((m) => m.from <= day && day <= m.to);

/* ---------- Reviews ---------- */
export const AFTER = [7, 30, 90];
/** When a module comes back: a week, a month and three months after you finished it, and never two within a week. */
export function dueOn(row?: Row) {
  if (!row?.first) return '';
  const at = row.reviews.findIndex((r) => !r);
  if (at < 0) return '';
  const day = add(row.first, AFTER[at]!);
  const last = at ? add(row.reviews[at - 1]!, 7) : day;
  return last > day ? last : day;
}
export type Due = { module: Module; on: string; nth: number };
export const reviews = (all: All): Due[] =>
  book.modules
    .map((module) => ({ module, row: rowOf(all, module.id) }))
    .filter(({ row }) => dueOn(row))
    .map(({ module, row }) => ({ module, on: dueOn(row), nth: row!.reviews.findIndex((r) => !r) + 1 }))
    .sort((a, b) => a.on.localeCompare(b.on));
/** The questions, and three of the ideas: others each time, so all of them come by. */
export function reviewSteps(all: All, { module, nth }: Pick<Due, 'module' | 'nth'>) {
  const known = stepsOf(module).filter((s) => !s.deep || has(all, module.id, s.key));
  const ideas = known.filter((s) => s.kind === 'idea');
  const some = Array.from({ length: Math.min(3, ideas.length) }, (_, i) => ideas[((nth - 1) * 3 + i) % ideas.length]!);
  return [...known.filter((s) => s.kind === 'question'), ...some];
}
/** Everything you have read so far, for a quick quiz. */
export const quizable = (all: All) => book.modules.flatMap((module) => stepsOf(module).filter((s) => isReading(s) && (has(all, module.id, s.key) || (finished(all, module) && !s.deep))).map((step) => ({ module, step })));

/* ---------- The week ---------- */
export const weekOf = (all: All, day: string) => rowOf(all, monday(day));
export const weekDone = (all: All, day: string) => book.week.map((w) => ({ name: w.name, done: !!weekOf(all, day)?.steps.includes(w.name.toLowerCase()) }));
const LOG = { learned: 'Learned', built: 'Built', stuck: 'Stuck on', mistake: 'Mistake, and the rule I take from it', byHand: 'By hand, without AI', goal: 'Goal for next week' };
export type Log = Record<keyof typeof LOG, string>;
const KEYS = Object.keys(LOG) as (keyof Log)[];
export const writeLog = (log: Log) => KEYS.filter((key) => log[key].trim()).map((key) => `${LOG[key]}:\n${log[key].trim()}`).join('\n\n');
export function readLog(text = ''): Log {
  const log: Log = { learned: '', built: '', stuck: '', mistake: '', byHand: '', goal: '' };
  let into: keyof Log | null = null;
  for (const line of text.split('\n')) {
    const key = KEYS.find((k) => line.trim() === `${LOG[k]}:`);
    if (key) into = key;
    else if (into) log[into] += `${line}\n`;
  }
  for (const key of KEYS) log[key] = log[key].trim();
  return log;
}
export const goal = (all: All, today: string) => readLog(weekOf(all, add(today, -7))?.words).goal;

/* ---------- What's next ---------- */
export type Job = { do: 'finish' | 'learn' | 'practice' | 'deeper'; module: Module } | ({ do: 'review' } & Due) | { do: 'log' };
/** Everything there is to do, and the day of the week decides what comes first. */
export function jobs(all: All, today: string): Job[] {
  const day = new Date(`${today}T12:00:00Z`).getUTCDay();
  const is = book.week.find((w) => w.day === day)?.name;
  const mine = book.modules.filter((m) => begun(all, m));
  const finish = mine.filter((module) => !left(all, module, main).length).map((module): Job => ({ do: 'finish', module }));
  const next = reading(all);
  const learn: Job[] = next ? [{ do: 'learn', module: next }] : [];
  const work = mine.find((m) => left(all, m, (s) => main(s) && !isReading(s)).length);
  const practice: Job[] = work ? [{ do: 'practice', module: work }] : [];
  const review = reviews(all).filter((r) => r.on <= today).map((r): Job => ({ do: 'review', ...r }));
  const log: Job[] = is === 'Review' && !weekOf(all, today)?.words ? [{ do: 'log' }] : [];
  const known = book.modules.find((m) => finished(all, m) && left(all, m, (s) => s.deep && isReading(s)).length);
  const deeper: Job[] = known ? [{ do: 'deeper', module: known }] : [];
  // A review that has waited for days goes before something new.
  const late = review.filter((r) => 'on' in r && diff(today, r.on) >= 3);
  const soon = review.filter((r) => !late.includes(r));
  if (is === 'Review') return [...finish, ...review, ...log, ...learn, ...practice, ...deeper];
  // Nothing to practice before you have read a bit of it.
  if ((is === 'Practice' || is === 'Build') && work && rowOf(all, work.id)?.steps.length) return [...finish, ...practice, ...late, ...learn, ...soon, ...deeper];
  return [...finish, ...late, ...learn, ...soon, ...practice, ...deeper];
}
