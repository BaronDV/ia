/** Trips and milestones: what has to be ready by when, and what you get for getting there. No screens and no saving. */
import { isHabit, isMoney, show, type Entry } from '../../today/src/calc';
import { add, diff, monday, nice } from '../../today/src/dates';
import { MILESTONE, TRIP, countsOf, entriesOf, stepsOf, type Goal, type Step, type Trip, type World } from './goals';

/* ---------- Trips ---------- */
export type Item = { id: string; name: string; trip: string; who: string; due: string; /** In pesos. */ cost: number; done: boolean; made: string };
export const BOTH = 'Both';
/** The first day, as far as it's known. */
export const starts = (t: Trip) => t.from || t.month;
/** Trips to come, the soonest first. Ones without a month are ideas for later. */
export const ahead = (trips: Trip[]) => trips.filter((t) => t.kind === TRIP && !t.done).sort((a, b) => (starts(a) || '9').localeCompare(starts(b) || '9') || a.made.localeCompare(b.made));
export function whenIs(t: Trip) {
  if (!starts(t)) return 'No month yet';
  if (!t.from) return nice(t.month, { month: 'long' });
  return t.until && t.until !== t.from ? `${nice(t.from)} to ${nice(t.until)}` : nice(t.from);
}
/** How long until it starts. Empty for a month that has begun, because the day isn't known. */
export function countdown(t: Trip, today: string) {
  const day = starts(t);
  if (!day) return '';
  const days = diff(day, today);
  if (days < 0) return !t.from ? '' : t.until >= today ? 'Right now' : 'Did you go?';
  if (days === 0) return t.from ? 'Today' : 'This month';
  return days < 14 ? `${days} ${days === 1 ? 'day' : 'days'} to go` : `${Math.floor(days / 7)} weeks to go`;
}
export const itemsOf = (items: Item[], trip: string) => items.filter((i) => i.trip === trip).sort((a, b) => Number(a.done) - Number(b.done) || (a.due || '9').localeCompare(b.due || '9') || a.made.localeCompare(b.made));
/** What is ready, what it costs so far, and what the whole list would cost. */
export function ready(items: Item[], trip: string) {
  const all = itemsOf(items, trip);
  const sum = (some: Item[]) => some.reduce((n, i) => n + i.cost, 0);
  return { done: all.filter((i) => i.done).length, all: all.length, booked: sum(all.filter((i) => i.done)), planned: sum(all) };
}
/** The next thing for each trip, when it's for this week and mine, or for both. One at a time, like a goal. */
export function tripWork(items: Item[], trips: Trip[], me: string, today: string) {
  const sunday = add(monday(add(today, 1)), 6);
  const open = new Map(ahead(trips).map((t) => [t.id, t]));
  return items
    .filter((i) => !i.done && i.due && i.due <= sunday && open.has(i.trip) && [me, BOTH, ''].includes(i.who))
    .sort((a, b) => a.due.localeCompare(b.due))
    .filter((i, n, all) => all.findIndex((other) => other.trip === i.trip) === n)
    .map((item) => ({ item, trip: open.get(item.trip)! }));
}
/** Things to do before a trip, and how many days before it. */
export const CHECKLISTS: Record<string, [todo: string, before: number][]> = {
  Abroad: [['Agree on the dates', 60], ['Ask for leave', 56], ['Check that both passports are valid long enough', 56], ['Check the entry rules', 56], ['Book the flights', 50], ['Book where to stay', 42], ['Get travel insurance', 21], ['Plan the days', 14], ['Sort out money and a data plan', 7], ['Check in online and pack', 1]],
  'Closer to home': [['Agree on the dates', 42], ['Ask for leave', 35], ['Book the ride or the flights', 35], ['Book where to stay', 28], ['List what to see and eat', 10], ['Check the weather and the roads', 3], ['Pack', 1]],
  'A hike': [['Choose a trail for your level', 35], ['Book the guide and the permits', 28], ['Walk or climb stairs once a week', 28], ['Check your shoes and rain gear', 10], ['Check the weather', 2], ['Pack water, food and a first aid kit', 1]],
};
/** A checklist with its days. What should have been done already is for this Sunday. */
export function checklist(name: string, trip: Trip, today: string): Pick<Item, 'name' | 'due'>[] {
  const day = starts(trip);
  const sunday = add(monday(add(today, 1)), 6);
  return (CHECKLISTS[name] ?? []).map(([todo, before]) => {
    const due = day ? add(day, -before) : '';
    return { name: todo, due: due && due < sunday && day > sunday ? sunday : due };
  });
}

/* ---------- Milestones ---------- */
/** How far along a goal is, in the unit its milestones use: days done, steps done, or the total. */
export function measure(g: Goal, w: World) {
  if (countsOf(g, w.savingNames).from === 'steps') return stepsOf(w.steps, g.id).filter((s) => s.done).length;
  const entries: Entry[] = entriesOf(g, w).filter((e) => e.day >= g.start && e.day <= w.today);
  return isHabit(g) ? new Set(entries.map((e) => e.day)).size : entries.reduce((n, e) => n + (e.amount ?? (isMoney(g) ? 0 : 1)), 0);
}
/** "10 days", "₱15,000", "6 books" or "3 steps". */
export function milestoneName(g: Goal, at: number) {
  const from = countsOf(g).from;
  if (from === 'steps') return `${at} ${at === 1 ? 'step' : 'steps'}`;
  if (isHabit(g)) return `${at} ${at === 1 ? 'day' : 'days'}`;
  if (from === 'trips') return `${at} ${at === 1 ? 'trip' : 'trips'}`;
  return show(g, at);
}
export const milestonesOf = (steps: Step[], goal: string) => steps.filter((s) => s.kind === MILESTONE && s.goal === goal).sort((a, b) => a.at - b.at);
/** Good places to stop and celebrate, that aren't chosen yet and aren't behind you. */
export function suggest(g: Goal, w: World) {
  const from = countsOf(g, w.savingNames).from;
  const all = from === 'steps' ? [3, 5, 10] : isHabit(g) ? [5, 10, 25, 50, 100] : [0.25, 0.5, 1].map((part) => (isMoney(g) ? g.target * part : Math.ceil(g.target * part)));
  const taken = new Set(milestonesOf(w.steps, g.id).map((m) => m.at));
  const now = measure(g, w);
  return [...new Set(all)].filter((at) => at > now && !taken.has(at));
}
export type Mark = { goal: Goal; mark: Step; now: number };
const marks = (goals: Goal[], w: World): Mark[] => goals.flatMap((goal) => milestonesOf(w.steps, goal.id).filter((m) => !m.done && m.at > 0).map((mark) => ({ goal, mark, now: measure(goal, w) })));
/** Reached, and not celebrated yet. */
export const reached = (goals: Goal[], w: World) => marks(goals, w).filter((m) => m.now >= m.mark.at);
/** The one that is closest. */
export const nearest = (goals: Goal[], w: World) => marks(goals, w).filter((m) => m.now < m.mark.at).sort((a, b) => b.now / b.mark.at - a.now / a.mark.at || a.mark.at - b.mark.at)[0];
export const REWARDS = ['A meal at our favourite place', 'A slow day off', 'Something I’ve wanted for a while', 'A movie night'];
