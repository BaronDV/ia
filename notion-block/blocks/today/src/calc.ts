/** The sums. They follow the same rules as the formulas in the Notion databases. */
import { add, diff, monday, nice } from './dates';

export const HABIT = 'Weekly habit';
export const TOTAL = 'Yearly total';
export const AREAS = ['Fitness', 'Money', 'Learning'];

export type Resolution = {
  id: string;
  name: string;
  area: string;
  type: string;
  target: number;
  unit: string;
  why: string;
  start: string;
  end: string;
};
export type Entry = { id: string; amount: number | null; day: string };

const num = (n: number) => n.toLocaleString('en', { maximumFractionDigits: 2 });
const cash = (n: number) =>
  n.toLocaleString('en', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });

export const isMoney = (r: Resolution) => r.area === 'Money';
export const isHabit = (r: Resolution) => r.type === HABIT;
export const isReady = (r: Resolution) => !!(r.type && r.target > 0 && r.start && r.end);

/** An amount with its unit, such as ₱1,500 or 3 books. */
export const show = (r: Resolution, n: number) =>
  isMoney(r) ? `${r.unit}${cash(n)}` : `${num(n)}${r.unit && n !== 1 ? ` ${r.unit}` : ''}`;
/** What an entry adds. A blank amount is one of something, but never money. */
export const worth = (r: Resolution, e: Entry) => e.amount ?? (isMoney(r) ? 0 : 1);

/** A week that starts part-way through asks for a fair share of the target. */
export function goalFor(r: Resolution, mon: string) {
  const offset = diff(r.start, mon);
  return offset > 0 && offset < 7 ? Math.max(1, Math.round((r.target * (7 - offset)) / 7)) : r.target;
}

const counted = (r: Resolution, entries: Entry[], from: string, to: string) =>
  entries.filter((e) => e.day >= r.start && e.day >= from && e.day <= to);
const sum = (r: Resolution, entries: Entry[]) => entries.reduce((n, e) => n + worth(r, e), 0);

export function weekOf(r: Resolution, entries: Entry[], mon: string, today: string) {
  const sunday = add(mon, 6);
  const week = counted(r, entries, mon, sunday < today ? sunday : today);
  return { days: new Set(week.map((e) => e.day)).size, sum: sum(r, week) };
}

export function calc(r: Resolution, entries: Entry[], today: string) {
  const mon = monday(today);
  const all = counted(r, entries, r.start, today);
  const loggedToday = all.some((e) => e.day === today);
  const goal = goalFor(r, mon);
  const week = weekOf(r, entries, mon, today).days;
  const left = Math.max(0, goal - week);
  const chances = 7 - diff(today, mon) - (loggedToday ? 1 : 0);

  const soFar = sum(r, all);
  const days = diff(r.end, r.start) + 1;
  const passed = Math.max(0, Math.min(days, diff(today, r.start)));
  const gap = soFar - (r.target * passed) / days;
  const weekly = Math.ceil((r.target - soFar) / Math.max(1, (days - passed) / 7));
  const sign = isMoney(r) ? r.unit : '';

  const open = today >= r.start && today <= r.end;
  let status: string;
  if (today < r.start) status = `Starts ${nice(r.start)}`;
  else if (today > r.end) status = 'Finished';
  else if (isHabit(r)) {
    status =
      left === 0
        ? 'Week done'
        : left > chances
          ? 'Fresh start on Monday'
          : `${left} more ${left === 1 ? 'day' : 'days'} this week`;
  } else if (soFar >= r.target) status = 'Goal reached';
  else if (gap >= 1) status = `${sign}${num(Math.floor(gap))} ahead`;
  else if (gap >= (-r.target * 7) / days) status = 'On pace';
  else status = `Behind. ${sign}${num(weekly)} a week gets you there`;

  return {
    status,
    open,
    loggedToday,
    goal,
    week,
    soFar,
    pace: (passed / days) * 100,
    percent: Math.max(0, Math.min(100, (soFar / r.target) * 100)),
  };
}
