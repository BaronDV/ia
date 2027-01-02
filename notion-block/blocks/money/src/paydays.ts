/** When payday is, and which cutoff a day belongs to. Paydays are the 10th and the 25th, or earlier when nobody works. */
import { add, diff } from '../../today/src/dates';

/** A cutoff goes by its usual payday, such as 2027-01-10, even when that year's money came on the 8th. */
export type Which = '10th' | '25th';
export type Cutoff = { key: string; which: Which; /** The day the money comes. */ from: string; /** The day before the next one. */ to: string };
/** Paydays someone changed by hand, by their usual day. */
export type Moved = Record<string, string>;

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
/** Holidays and days off in the Philippines that fall on the same date each year. */
const FIXED = ['01-01', '04-09', '05-01', '06-12', '08-21', '11-01', '11-02', '11-30', '12-08', '12-24', '12-25', '12-30', '12-31'];
/** The Sunday the days off of Holy Week lead up to. */
function easter(y: number) {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7;
  const f = d + e - 7 * Math.floor((a + 11 * d + 22 * e) / 451) + 114;
  return `${y}-${String(Math.floor(f / 31)).padStart(2, '0')}-${String((f % 31) + 1).padStart(2, '0')}`;
}
/** The end of Ramadan and the Feast of Sacrifice are announced late, so those paydays are changed by hand. */
export function dayOff(day: string) {
  if (weekday(day) % 6 === 0) return true;
  if (FIXED.includes(day.slice(5))) return true;
  if (day.slice(5, 7) === '08' && Number(day.slice(8)) > 24 && weekday(day) === 1) return true; // National Heroes Day
  const before = diff(easter(Number(day.slice(0, 4))), day);
  return before >= 1 && before <= 3;
}

const month = (key: string, by: number) => add(`${key.slice(0, 7)}-01`, by > 0 ? 32 : -1).slice(0, 7);
export const nextKey = (key: string) => (key.endsWith('10') ? `${key.slice(0, 7)}-25` : `${month(key, 1)}-10`);
export const previousKey = (key: string) => (key.endsWith('25') ? `${key.slice(0, 7)}-10` : `${month(key, -1)}-25`);

/** The day the money is expected, when nobody changed it. */
export function usual(key: string) {
  let day = key;
  while (dayOff(day)) day = add(day, -1);
  return day;
}
export const payday = (key: string, moved: Moved = {}) => moved[key] || usual(key);
export const cutoff = (key: string, moved: Moved = {}): Cutoff => ({ key, which: key.endsWith('10') ? '10th' : '25th', from: payday(key, moved), to: add(payday(nextKey(key), moved), -1) });
/** The cutoff a day is in. */
export function cutoffOf(day: string, moved: Moved = {}) {
  let key = `${month(day, 1)}-10`;
  while (payday(key, moved) > day) key = previousKey(key);
  return cutoff(key, moved);
}
