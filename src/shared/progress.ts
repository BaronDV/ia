import { addDays, daysBetween, minutesOf, weekday, weekStart, type LocalNow } from './dates';
import type { Entry, Resolution, Tone } from './types';

type Goal = Pick<
  Resolution,
  'id' | 'title' | 'category' | 'kind' | 'target' | 'unit' | 'step' | 'startDate' | 'endDate'
>;
type Log = Pick<Entry, 'resolutionId' | 'date' | 'amount'>;

const cents = (n: number): number => Math.round(n * 100) / 100;
const earlier = (a: string, b: string): string => (a < b ? a : b);
const later = (a: string, b: string): string => (a > b ? a : b);

type Unit = Pick<Goal, 'category' | 'unit'>;

/** The amount alone, with a currency sign for money: $1,250.50 or 12. */
export function formatNumber(goal: Unit, amount: number): string {
  const number = amount.toLocaleString('en-US', {
    minimumFractionDigits: goal.category === 'money' && !Number.isInteger(amount) ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return goal.category === 'money' ? `${goal.unit}${number}` : number;
}

/** The amount with its unit: 12 books, 1 book, 5 km. */
export function formatAmount(goal: Unit, amount: number): string {
  const number = formatNumber(goal, amount);
  if (goal.category === 'money' || !goal.unit) return number;
  return `${number} ${amount === 1 ? goal.unit.replace(/([^s])s$/, '$1') : goal.unit}`;
}

// Weekly habits -------------------------------------------------------------

export interface WeekResult {
  start: string;
  /** Monday to Sunday: was anything logged that day? */
  days: boolean[];
  done: number;
  target: number;
  met: boolean;
}

/** Counts days rather than entries, so a double tap can't inflate the week. */
export function weekResult(goal: Goal, entries: Log[], start: string): WeekResult {
  const end = addDays(start, 6);
  const days = Array<boolean>(7).fill(false);
  for (const entry of entries) {
    if (entry.resolutionId === goal.id && entry.date >= start && entry.date <= end) {
      days[weekday(entry.date)] = true;
    }
  }
  // The first and last weeks can be partial. Asking for the full target in a
  // three-day week would start the year with a failure.
  const active = daysBetween(later(start, goal.startDate), earlier(end, goal.endDate)) + 1;
  const target = active >= 7 ? goal.target : Math.max(1, Math.round((goal.target * active) / 7));
  const done = days.filter(Boolean).length;
  return { start, days, done, target, met: done >= target };
}

/** Finished weeks only, oldest first. */
export function pastWeeks(goal: Goal, entries: Log[], today: string): WeekResult[] {
  const weeks: WeekResult[] = [];
  const current = weekStart(today);
  for (
    let start = weekStart(goal.startDate);
    start < current && start <= goal.endDate;
    start = addDays(start, 7)
  ) {
    weeks.push(weekResult(goal, entries, start));
  }
  return weeks;
}

// Yearly totals -------------------------------------------------------------

export interface TotalResult {
  sum: number;
  percent: number;
  /** Where an even pace would be at the start of today, as a percentage. */
  expectedPercent: number;
  /** Positive when ahead of an even pace. */
  difference: number;
  remaining: number;
  /** Needed each week to finish on time. */
  perWeek: number;
  daysLeft: number;
}

export function totalResult(goal: Goal, entries: Log[], today: string): TotalResult {
  let sum = 0;
  for (const entry of entries) if (entry.resolutionId === goal.id) sum += entry.amount;
  sum = cents(sum);
  const length = daysBetween(goal.startDate, goal.endDate) + 1;
  // Measured from the start of today, so nobody is behind on day one.
  const elapsed = Math.min(Math.max(daysBetween(goal.startDate, today), 0), length);
  const expected = (goal.target * elapsed) / length;
  const remaining = cents(Math.max(goal.target - sum, 0));
  const daysLeft = Math.max(daysBetween(later(today, goal.startDate), goal.endDate) + 1, 0);
  return {
    sum,
    percent: Math.min((sum / goal.target) * 100, 100),
    expectedPercent: (elapsed / length) * 100,
    difference: cents(sum - expected),
    remaining,
    perWeek: remaining / Math.max(daysLeft / 7, 1),
    daysLeft,
  };
}

// Plain-language status -----------------------------------------------------

export interface Status {
  tone: Tone;
  text: string;
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Rounds a "per week" or "ahead by" figure to something a person would say. */
function readable(goal: Goal, amount: number): string {
  const rounded = amount >= 10 ? Math.ceil(amount) : Math.ceil(amount * 10) / 10;
  return formatAmount(goal, rounded);
}

export function status(goal: Goal, entries: Log[], today: string, showAmounts = true): Status {
  const untilStart = daysBetween(today, goal.startDate);
  if (untilStart > 0) {
    return { tone: 'quiet', text: untilStart === 1 ? 'Starts tomorrow' : `Starts in ${untilStart} days` };
  }
  return goal.kind === 'weekly'
    ? weeklyStatus(goal, entries, today)
    : totalStatus(goal, entries, today, showAmounts);
}

function weeklyStatus(goal: Goal, entries: Log[], today: string): Status {
  if (today > goal.endDate) {
    const weeks = pastWeeks(goal, entries, today);
    return { tone: 'quiet', text: `Finished. You kept ${weeks.filter((w) => w.met).length} of ${plural(weeks.length, 'week')}` };
  }
  const week = weekResult(goal, entries, weekStart(today));
  if (week.met) return { tone: 'done', text: 'Done for the week' };

  const need = week.target - week.done;
  const lastDay = earlier(addDays(week.start, 6), goal.endDate);
  const chances = daysBetween(today, lastDay) + (week.days[weekday(today)] ? 0 : 1);
  if (need > chances) {
    return chances === 0
      ? { tone: 'quiet', text: 'Fresh start on Monday' }
      : { tone: 'behind', text: `You can still make ${week.done + chances} of ${week.target} this week` };
  }
  if (need === chances) {
    return { tone: 'watch', text: chances === 1 ? 'Today would finish the week' : `Every day left counts: ${need} to go` };
  }
  return { tone: 'good', text: `${plural(need, 'more day')} this week` };
}

function totalStatus(goal: Goal, entries: Log[], today: string, showAmounts: boolean): Status {
  const total = totalResult(goal, entries, today);
  if (total.remaining === 0) return { tone: 'done', text: 'You did it' };
  if (today > goal.endDate) {
    return { tone: 'quiet', text: `Finished at ${Math.floor(total.percent)}%` };
  }
  // A difference smaller than one quick log, or 2% of the target, is noise.
  const slack = Math.max(goal.step, goal.target * 0.02);
  const tone: Tone = total.difference >= -slack ? 'good' : 'behind';
  if (!showAmounts) {
    if (total.difference > slack) return { tone, text: 'Ahead of pace' };
    return { tone, text: tone === 'good' ? 'On pace' : 'Behind pace' };
  }
  if (total.difference > slack) {
    const ahead = total.difference >= 10 ? Math.floor(total.difference) : Math.floor(total.difference * 10) / 10;
    return { tone, text: `${formatAmount(goal, ahead)} ahead of pace` };
  }
  const rate =
    total.daysLeft > 7
      ? `${readable(goal, total.perWeek)} a week gets you there`
      : `${formatAmount(goal, total.remaining)} to go`;
  return { tone, text: tone === 'good' ? `On pace. ${rate}` : rate };
}

export const loggedOn = (goal: Pick<Goal, 'id'>, entries: Log[], date: string): boolean =>
  entries.some((entry) => entry.resolutionId === goal.id && entry.date === date);

export const isActive = (goal: Pick<Resolution, 'startDate' | 'endDate' | 'archived'>, date: string): boolean =>
  !goal.archived && date >= goal.startDate && date <= goal.endDate;

// Reminders -----------------------------------------------------------------

/** How far back a missed check, or a clock change, can still be caught up. */
export const CATCH_UP_MINUTES = 60;

/** Minutes since `time` today, or null when it hasn't come yet or is long past. */
export function minutesPast(time: string, now: LocalNow): number | null {
  const past = now.minutes - minutesOf(time);
  return past >= 0 && past <= CATCH_UP_MINUTES ? past : null;
}

/** Quiet once today is logged, the week is done, or the total is reached. */
export function wantsReminder(goal: Resolution, entries: Log[], now: LocalNow): boolean {
  if (!goal.reminderTime || !isActive(goal, now.date)) return false;
  if (((goal.reminderDays >> weekday(now.date)) & 1) === 0) return false;
  if (loggedOn(goal, entries, now.date)) return false;
  return goal.kind === 'weekly'
    ? !weekResult(goal, entries, weekStart(now.date)).met
    : totalResult(goal, entries, now.date).remaining > 0;
}

// Weekly review -------------------------------------------------------------

/** On Sunday, review the week that is ending. Otherwise, the one before. */
export const reviewWeek = (today: string): string =>
  weekday(today) === 6 ? weekStart(today) : addDays(weekStart(today), -7);
