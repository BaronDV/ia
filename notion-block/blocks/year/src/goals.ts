/** What counts for each goal, and what comes next. No screens and no saving here. */
import { calc, isHabit, isMoney, show, weekResult, type Entry, type Resolution } from '../../today/src/calc';
import { add, monday } from '../../today/src/dates';

/** A resolution, and what fills it in: the log, its steps, trips, or savings with this name in the expenses app. */
export type Goal = Resolution & { counts: string };
export type Logged = { id: string; goal: string; amount: number | null; day: string; made: string };
export type Step = { id: string; name: string; kind: string; goal: string; due: string; done: boolean; doneOn: string; at: number; reward: string; made: string };
export type Trip = { id: string; name: string; kind: string; month: string; from: string; until: string; budget: number; done: boolean; made: string };
export type Saved = { id: string; name: string; /** In centavos. */ amount: number; day: string };
export const STEP = 'Step';
export const MILESTONE = 'Milestone';
export const TRIP = 'Trip';

/* ---------- What counts ---------- */
export type From = 'log' | 'steps' | 'trips' | 'saving';
export type Counts = { from: From; joint: boolean; /** The name of the savings. */ name: string };
export function readCounts(text: string): Counts {
  const joint = /^joint\b/i.test(text);
  const rest = text.replace(/^joint\b\s*/i, '').trim();
  const saving = /^saving:\s*(.*)$/i.exec(rest);
  const from = saving ? 'saving' : rest === 'steps' || rest === 'trips' ? rest : 'log';
  return { from, joint, name: saving?.[1] ?? '' };
}
export const writeCounts = ({ from, joint, name }: Counts) => [joint && 'joint', from === 'saving' ? `saving: ${name}` : from !== 'log' && from].filter(Boolean).join(' ');

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** A first guess, from the words in the goal and the savings in the expenses app. */
export function guess(g: Pick<Goal, 'name' | 'area' | 'unit' | 'target' | 'type'>, savings: string[]): Counts {
  const words = `${g.name} ${g.unit}`;
  if (isMoney(g as Resolution)) {
    const joint = /\b(joint|together|shared)\b/i.test(words);
    const alike = savings.find((s) => same(s, g.name)) ?? savings.find((s) => joint && /\b(joint|together|shared)\b/i.test(s));
    return { from: alike ? 'saving' : 'log', joint, name: alike ?? '' };
  }
  if (isHabit(g as Resolution)) return { from: 'log', joint: false, name: '' };
  if (/\b(trips?|travel)\b/i.test(words)) return { from: 'trips', joint: false, name: '' };
  return { from: g.area === 'Work' || (g.target <= 1 && !g.unit) ? 'steps' : 'log', joint: false, name: '' };
}
export const countsOf = (g: Goal, savings: string[] = []) => (g.counts ? readCounts(g.counts) : guess(g, savings));

export type Side = { goals: Goal[]; log: Logged[]; savings: Saved[] };
export type World = { me: Side; other: Side; trips: Trip[]; steps: Step[]; savingNames: string[]; today: string };

const logged = (side: Side, id: string): Entry[] => side.log.filter((e) => e.goal === id).map(({ id, amount, day }) => ({ id, amount, day }));
const saved = (side: Side, name: string): Entry[] => side.savings.filter((s) => name && same(s.name, name)).map(({ id, amount, day }) => ({ id, amount: amount / 100, day }));
/** The same goal on the other one's page, when they save for it together. */
export const twin = (w: World) => w.other.goals.find((g) => countsOf(g).joint);
/** When a trip counts: its last day, or the month it was planned for, but never later than today. */
const went = (t: Trip, g: Goal, today: string) => {
  const day = t.until || t.from || t.month || today;
  return day > today ? today : day < g.start ? g.start : day;
};
/** Everything that counts for a goal, whoever did it and wherever it was written down. */
export function entriesOf(g: Goal, w: World): Entry[] {
  const c = countsOf(g, w.savingNames);
  const mine = [...logged(w.me, g.id), ...(c.from === 'saving' ? saved(w.me, c.name) : [])];
  if (c.from === 'trips') mine.push(...w.trips.filter((t) => t.kind === TRIP && t.done).map((t) => ({ id: t.id, amount: 1, day: went(t, g, w.today) })));
  const theirs = c.joint ? twin(w) : undefined;
  if (!theirs) return mine;
  const other = countsOf(theirs);
  return [...mine, ...logged(w.other, theirs.id), ...saved(w.other, other.name || (other.from === 'log' ? theirs.name : ''))];
}

/* ---------- How it goes ---------- */
export const stepsOf = (steps: Step[], goal: string) => steps.filter((s) => s.kind !== MILESTONE && s.goal === goal).sort((a, b) => Number(a.done) - Number(b.done) || (a.due || '9').localeCompare(b.due || '9') || a.made.localeCompare(b.made));
export const nextStep = (steps: Step[], goal: string) => stepsOf(steps, goal).find((s) => !s.done);
export type Progress = { /** From 0 to 1. */ share: number; says: string; status: string; behind: boolean; soFar: number; reached: boolean; week: number; goal: number; doneToday: boolean };
export function progress(g: Goal, w: World): Progress {
  const c = countsOf(g, w.savingNames);
  if (c.from === 'steps') {
    const all = stepsOf(w.steps, g.id);
    const done = all.filter((s) => s.done).length;
    const late = all.some((s) => !s.done && s.due && s.due < w.today);
    return { share: all.length ? done / all.length : 0, says: all.length ? `${done} of ${all.length} ${all.length === 1 ? 'step' : 'steps'}` : 'No steps yet', status: '', behind: late, soFar: done, reached: false, week: 0, goal: 0, doneToday: false };
  }
  const entries = entriesOf(g, w);
  const r = calc(g, entries, w.today);
  const habit = isHabit(g);
  const of = (n: number) => show({ ...g, unit: isMoney(g) ? g.unit : '' }, n);
  return {
    share: habit ? Math.min(1, r.week / r.goal) : r.percent / 100,
    says: habit ? `${r.week} of ${r.goal} ${r.goal === 1 ? 'day' : 'days'} this week` : `${of(r.soFar)} of ${show(g, g.target)}`,
    status: r.status,
    behind: r.slipping,
    soFar: r.soFar,
    reached: !habit && r.soFar >= g.target,
    week: r.week,
    goal: r.goal,
    doneToday: r.loggedToday,
  };
}
/** What one week came to. */
export function weekSays(g: Goal, w: World, mon: string) {
  if (countsOf(g, w.savingNames).from !== 'steps') return weekResult(g, entriesOf(g, w), mon, w.today);
  const done = stepsOf(w.steps, g.id).filter((s) => s.done && s.doneOn >= mon && s.doneOn <= add(mon, 6)).length;
  return done ? `${done} ${done === 1 ? 'step' : 'steps'} done` : 'No steps done';
}
/** Two targets for one joint goal, when they differ. */
export function disagree(w: World) {
  const mine = w.me.goals.find((g) => countsOf(g, w.savingNames).joint);
  const theirs = twin(w);
  return mine && theirs && mine.target !== theirs.target ? { mine, theirs } : null;
}

/* ---------- This week ---------- */
export const running = (goals: Goal[], today: string) => goals.filter((g) => g.end >= today);
/** The next step of each goal, when it's due by Sunday. On a Sunday, that's the week ahead. */
export function thisWeek(goals: Goal[], steps: Step[], today: string) {
  const sunday = add(monday(add(today, 1)), 6);
  return running(goals, today)
    .map((goal) => ({ goal, step: nextStep(steps, goal.id) }))
    .filter((one): one is { goal: Goal; step: Step } => !!one.step && (!one.step.due || one.step.due <= sunday))
    .sort((a, b) => (a.step.due || '9').localeCompare(b.step.due || '9'));
}
export const without = (goals: Goal[], steps: Step[], today: string) => running(goals, today).filter((g) => !nextStep(steps, g.id));
export const weekNumber = (today: string) => Math.ceil((Date.parse(today) - Date.parse(`${today.slice(0, 4)}-01-01`)) / 864e5 / 7 + 1 / 7);
/** The week a check-in is about: this one on a Sunday, and last week's on a Monday when Sunday was missed. */
export function toClose(today: string, closed: (mon: string) => boolean) {
  const mon = monday(today);
  if (add(mon, 6) === today) return closed(mon) ? '' : mon;
  return mon === today && !closed(add(mon, -7)) ? add(mon, -7) : '';
}

/* ---------- Ideas ---------- */
const IDEAS: Record<string, string[]> = {
  Fitness: ['Pick my days for this week', 'Pack my bag the night before', 'Ask someone to come with me'],
  Money: ['Decide how much from each payday', 'Move the first amount on payday', 'Keep it in an account of its own'],
  Learning: ['Choose the first one', 'Read 10 pages before bed', 'Put it next to my bed'],
  Work: ['Write down what I’m going for', 'Ask what the next level needs', 'Finish one lesson', 'Update my CV'],
  trips: ['Pick a month', 'Agree on a budget', 'List three places'],
  Other: ['Write down what done looks like', 'Ask someone who has done it', 'Pick a day for it'],
};
const SMALLER: Record<string, string> = { Fitness: 'Ten minutes, today', Money: 'Put away a small amount, today', Learning: 'Two pages, today', Work: 'Fifteen minutes on it, today' };
export function ideas(g: Goal, steps: Step[], behind: boolean) {
  const all = [...(behind ? [SMALLER[g.area] ?? 'The smallest part of it, today'] : []), ...((countsOf(g).from === 'trips' ? IDEAS.trips : IDEAS[g.area]) ?? IDEAS.Other!)];
  return all.filter((idea) => !stepsOf(steps, g.id).some((s) => same(s.name, idea))).slice(0, 4);
}
