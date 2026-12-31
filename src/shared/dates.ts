/**
 * Calendar dates are plain YYYY-MM-DD strings in the person's own time zone.
 * Arithmetic goes through UTC midnight, so clock changes can't shift a day.
 */
const DAY = 86_400_000;

const toMs = (date: string): number => Date.parse(`${date}T00:00:00Z`);
const fromMs = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = toMs(value);
  // Rejects dates that roll over, such as 2027-02-30.
  return !Number.isNaN(ms) && fromMs(ms) === value;
}

export const addDays = (date: string, days: number): string => fromMs(toMs(date) + days * DAY);

/** Whole days from `a` to `b`. Positive when `b` is later. */
export const daysBetween = (a: string, b: string): number => Math.round((toMs(b) - toMs(a)) / DAY);

/** 0 is Monday, 6 is Sunday. */
export const weekday = (date: string): number => (new Date(toMs(date)).getUTCDay() + 6) % 7;

/** The Monday of the week that contains `date`. */
export const weekStart = (date: string): string => addDays(date, -weekday(date));

export interface LocalNow {
  date: string;
  /** Minutes since local midnight. */
  minutes: number;
}

export function localNow(timeZone: string, instant: number): LocalNow {
  const parts: Record<string, string> = {};
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  for (const part of format.formatToParts(instant)) parts[part.type] = part.value;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Accepts quarter hours only, because reminders are checked every 15 minutes. */
export const isQuarterHour = (value: unknown): value is string =>
  typeof value === 'string' && /^([01]\d|2[0-3]):(00|15|30|45)$/.test(value);

export function minutesOf(time: string): number {
  const [hours, minutes] = time.split(':');
  return Number(hours) * 60 + Number(minutes);
}

/**
 * In December a resolution is usually for next year. In January it is for the
 * year that just began, even when it is set up a few days late.
 */
export function defaultPeriod(today: string): { startDate: string; endDate: string } {
  const year = Number(today.slice(0, 4));
  const month = today.slice(5, 7);
  if (month === '12') return { startDate: `${year + 1}-01-01`, endDate: `${year + 1}-12-31` };
  if (month === '01') return { startDate: `${year}-01-01`, endDate: `${year}-12-31` };
  return { startDate: today, endDate: `${year}-12-31` };
}

export function formatDate(date: string, options: Intl.DateTimeFormatOptions, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(toMs(date));
}
