/** What's done, what's next, and when something comes back. No screens and no Notion here. */
import { add, diff, monday } from '../../today/src/dates';
import { book, isReading, stepsOf, type Chapter, type Module, type Placed } from './book';

/** One row of the progress list: a module, a week (its Monday), or the ticks of the plan. */
export type Row = {
  id: string;
  name: string;
  key: string;
  /** The ids of everything ticked. One with a ! in front is worth another look. */
  steps: string[];
  /** The day the first pass was finished. Reviews count from here. */
  first: string;
  reviews: [string, string, string];
  hours: number | null;
  /** The week's log. */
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
export const left = (all: All, m: Module, which: (s: Placed) => boolean) => stepsOf(m).filter((s) => which(s) && !has(all, m.id, s.id));
const main = (s: Placed) => !s.deep;
const toDo = (s: Placed) => main(s) && !isReading(s);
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
/** How many things one review asks. */
export const MOST = 10;
/** What you missed comes first, then questions, then three of the ideas: others each time, so all of them come by. */
export function reviewSteps(all: All, { module, nth }: Pick<Due, 'module' | 'nth'>) {
  const known = stepsOf(module).filter((s) => !s.deep || has(all, module.id, s.id));
  const some = (kind: Placed['kind'], most: number, not: Placed[] = []) => {
    const from = known.filter((s) => s.kind === kind && !not.includes(s));
    return Array.from({ length: Math.min(most, from.length) }, (_, i) => from[((nth - 1) * most + i) % from.length]!);
  };
  const missed = known.filter((s) => (s.kind === 'idea' || s.kind === 'question') && has(all, module.id, `!${s.id}`)).slice(0, MOST);
  return [...missed, ...some('question', MOST - 3, missed), ...some('idea', 3, missed)].slice(0, MOST);
}
export type At = { module: Module; step: Placed };
const everyStep = () => book.modules.flatMap((module) => stepsOf(module).map((step): At => ({ module, step })));
/** What you said you didn't know, or got wrong. */
export const missed = (all: All) => everyStep().filter(({ module, step }) => has(all, module.id, `!${step.id}`));
/** The ones for a module you're on or have finished. New ones come first. */
const ofMine = (all: All, which: (s: Placed) => boolean) => {
  const mine = everyStep().filter(({ module, step }) => which(step) && (begun(all, module) || finished(all, module)));
  const seen = ({ module, step }: At) => has(all, module.id, step.id);
  return [...mine.filter((x) => !seen(x)), ...mine.filter(seen)];
};
export const cases = (all: All) => ofMine(all, (s) => s.kind === 'case');
export const interviews = (all: All) => ofMine(all, (s) => s.kind === 'question' && !!s.interview);
/** Everything you have read so far, for a quick quiz. */
export const quizable = (all: All) => everyStep().filter(({ module, step: s }) => (s.kind === 'idea' || s.kind === 'question') && (has(all, module.id, s.id) || (finished(all, module) && !s.deep)));

/* ---------- The week ---------- */
export const weekOf = (all: All, day: string) => rowOf(all, monday(day));
const WEEK = ['Learn', 'Practice', 'Build', 'Review'];
export const weekDone = (all: All, day: string) => WEEK.map((name) => ({ name, done: !!weekOf(all, day)?.steps.includes(name.toLowerCase()) }));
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
/** The next few things to read, all from one chapter. One or two that would be left over come along. */
export const SITTING = 4;
export function sitting(all: All, m: Module, deep = false) {
  const unread = left(all, m, (s) => s.deep === deep && isReading(s));
  const same = unread.filter((s) => s.chapter === unread[0]!.chapter);
  return same.slice(0, same.length <= SITTING + 2 ? same.length : SITTING);
}
/** What to do at a keyboard in the chapters you've read, and what comes after that. */
export function practice(all: All, m: Module) {
  const unread = new Set<Chapter>(left(all, m, (s) => main(s) && isReading(s)).map((s) => s.chapter));
  const work = left(all, m, toDo);
  return { ready: work.filter((s) => !unread.has(s.chapter)), later: work.filter((s) => unread.has(s.chapter)) };
}
export type Job = { do: 'finish' | 'learn' | 'practice' | 'deeper'; module: Module } | ({ do: 'review' } & Due);
/** Everything there is to do, the first thing first. Any day is a good day. */
export function jobs(all: All, today: string): Job[] {
  const mine = book.modules.filter((m) => begun(all, m));
  const finish = mine.filter((module) => !left(all, module, main).length).map((module): Job => ({ do: 'finish', module }));
  const next = reading(all);
  const learn: Job[] = next ? [{ do: 'learn', module: next }] : [];
  // You do what you've just read before you read more.
  const ready = mine.find((m) => practice(all, m).ready.length);
  const work = ready ?? mine.find((m) => left(all, m, toDo).length);
  const doing: Job[] = work ? [{ do: 'practice', module: work }] : [];
  const review = reviews(all).filter((r) => r.on <= today).map((r): Job => ({ do: 'review', ...r }));
  const known = book.modules.find((m) => finished(all, m) && left(all, m, (s) => s.deep && isReading(s)).length);
  const deeper: Job[] = known ? [{ do: 'deeper', module: known }] : [];
  // A review that has waited for days goes before something new.
  const late = review.filter((r) => 'on' in r && diff(today, r.on) >= 3);
  const soon = review.filter((r) => !late.includes(r));
  return [...finish, ...late, ...(ready ? [...doing, ...learn] : learn), ...soon, ...(ready ? [] : doing), ...deeper];
}
