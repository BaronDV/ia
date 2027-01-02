/** One line for each part of the year, with something for today on it. No screens and no saving. */
import { isMoney } from '../../today/src/calc';
import { add, diff, monday } from '../../today/src/dates';
import { MILESTONE, TRIP, countsOf, ideas, progress, running, stepsOf, type Goal, type Step, type World } from './goals';
import { daysSay, gymDay, sessionOn, sessions, small, type GymRow } from './gym';
import { ahead, itemsOf, BOTH, type Item } from './plans';
import type { Trip } from './goals';

export const ORDER = ['gym', 'money', 'trips', 'learning', 'work', 'other'] as const;
export type Category = (typeof ORDER)[number];
const AREA: Record<string, Category> = { Fitness: 'gym', Money: 'money', Learning: 'learning', Work: 'work' };
export function categoryOf(g: Goal): Category {
  if (isMoney(g)) return 'money';
  if (AREA[g.area]) return AREA[g.area]!;
  return countsOf(g).from === 'trips' || /\b(trips?|travel\w*|hik\w*)\b/i.test(`${g.name} ${g.unit}`) ? 'trips' : 'other';
}
export const goalsIn = (c: Category, goals: Goal[], today: string) => running(goals, today).filter((g) => categoryOf(g) === c);
export const nameOf = (c: Category, goals: Goal[]) => {
  if (c === 'learning') return goals.some((g) => categoryOf(g) === c && /\b(books?|read\w*)\b/i.test(`${g.name} ${g.unit}`)) ? 'Reading' : 'Learning';
  return { gym: 'Gym', money: 'Money', trips: 'Trips', work: 'Career', other: 'Everything else' }[c];
};

/** What the year page knows, and whose page it is. */
export type Known = { w: World; items: Item[]; gym: GymRow[]; me: string; other: string };
/** Without a plan for the gym, every bit of movement counts and nothing is ever missed. */
export const gentle = (k: Known) => sessions(k.gym).length === 0;
export const has = (k: Known): Category[] => ORDER.filter((c) => goalsIn(c, k.w.me.goals, k.w.today).length > 0 || (c === 'money' && k.w.me.goals.length > 0) || (c === 'trips' && k.w.trips.some((t) => t.kind === TRIP && !t.done)));

export type Today =
  | { kind: 'gym'; says: string; done: boolean }
  | { kind: 'small'; says: string; done: boolean }
  | { kind: 'step'; says: string; done: false; step: Step; goal: Goal }
  | { kind: 'item'; says: string; done: false; item: Item; trip: Trip }
  | { kind: 'idea'; says: string; done: false; goal: Goal }
  | { kind: 'done'; says: string; done: true }
  | { kind: 'none'; says: string; done: false };

const loggedToday = (k: Known, goals: Goal[]) => goals.some((g) => k.w.me.log.some((e) => e.goal === g.id && e.day === k.w.today));
/** Everything it could be today: what you planned first, then ideas. */
export function options(c: Category, k: Known): Today[] {
  const { w } = k;
  const goals = goalsIn(c, w.me.goals, w.today);
  const open = goals.flatMap((goal) => stepsOf(w.steps, goal.id).filter((s) => !s.done).map((step) => ({ kind: 'step' as const, says: step.name, done: false as const, step, goal }))).sort((a, b) => (a.step.due || '9').localeCompare(b.step.due || '9'));
  const trips = c !== 'trips' ? [] : ahead(w.trips).flatMap((trip) => itemsOf(k.items, trip.id).filter((i) => !i.done && [k.me, BOTH, ''].includes(i.who)).slice(0, 2).map((item) => ({ kind: 'item' as const, says: item.name, done: false as const, item, trip })));
  const more = goals.flatMap((goal) => ideas(goal, w.steps, progress(goal, w).behind).map((idea) => ({ kind: 'idea' as const, says: idea, done: false as const, goal })));
  return [...trips, ...open, ...more];
}
/** Today's thing. `turn` is how often you asked for another one. */
export function todayIn(c: Category, k: Known, turn = 0): Today {
  const { w } = k;
  const goals = goalsIn(c, w.me.goals, w.today);
  if (c === 'gym') {
    if (!gentle(k)) {
      const day = gymDay(k.gym, w.today);
      return { kind: 'gym', says: day.says, done: day.done };
    }
    return loggedToday(k, goals) ? { kind: 'small', says: 'You moved today', done: true } : { kind: 'small', says: small(w.today, turn, k.other), done: false };
  }
  const did = loggedToday(k, goals);
  const finished = w.steps.find((s) => s.done && s.doneOn === w.today && s.kind !== MILESTONE && goals.some((g) => g.id === s.goal));
  if (!turn && (finished || did)) return { kind: 'done', says: finished?.name ?? 'Done for today', done: true };
  const all = options(c, k);
  return all[(turn - (finished || did ? 1 : 0)) % Math.max(1, all.length)] ?? { kind: 'none', says: c === 'trips' ? 'Plan your first trip' : 'Nothing for today', done: false };
}
/** How a goal goes, in a few words. Without a gym plan, it only ever counts up. */
export function saysOf(g: Goal, k: Known) {
  const p = progress(g, k.w);
  if (categoryOf(g) !== 'gym' || !gentle(k) || g.type !== 'Weekly habit') return p.says;
  const days = new Set(k.w.me.log.filter((e) => e.goal === g.id).map((e) => e.day));
  return daysSay([...days].filter((d) => d >= monday(k.w.today)).length, days.size);
}

/* ---------- After a while away ---------- */
/** The last day you ticked or logged anything. */
export function lastSeen(k: Known, extra: string[] = []) {
  const days = [...k.w.me.log.map((e) => e.day), ...k.w.steps.map((s) => s.doneOn), ...k.gym.map((r) => r.day), ...extra].filter((d) => d && d <= k.w.today);
  return days.sort().at(-1) ?? '';
}
export type Slipped = { kind: 'step'; step: Step; goal: Goal } | { kind: 'item'; item: Item; trip: Trip } | { kind: 'gym'; days: number };
/** What was due while you were away, when that was three days or more. */
export function slipped(k: Known, since: string): Slipped[] {
  const { w } = k;
  if (!since || diff(w.today, since) < 3) return [];
  const calm = gentle(k);
  const goals = running(w.me.goals, w.today).filter((g) => !(calm && categoryOf(g) === 'gym'));
  const steps = goals.flatMap((goal) => stepsOf(w.steps, goal.id).filter((s) => !s.done && s.due && s.due < w.today).map((step) => ({ kind: 'step' as const, step, goal })));
  const items = ahead(w.trips).flatMap((trip) => itemsOf(k.items, trip.id).filter((i) => !i.done && i.due && i.due < w.today && [k.me, BOTH, ''].includes(i.who)).map((item) => ({ kind: 'item' as const, item, trip })));
  const away = Array.from({ length: diff(w.today, since) }, (_, i) => add(since, i + 1));
  const gym = !calm && goals.some((g) => categoryOf(g) === 'gym') && !away.some((d) => sessionOn(k.gym, d)) ? [{ kind: 'gym' as const, days: away.length }] : [];
  const due = (one: (typeof items)[number] | (typeof steps)[number]) => (one.kind === 'item' ? one.item.due : one.step.due);
  return [...gym, ...[...items, ...steps].sort((a, b) => due(a).localeCompare(due(b)))];
}
