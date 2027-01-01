/** Dates are always the viewer's own day, written as YYYY-MM-DD. */
const parts = (day: string) => day.split('-').map(Number) as [number, number, number];
const pad = (n: number) => String(n).padStart(2, '0');

export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());

const local = (day: string) => {
  const [y, m, d] = parts(day);
  return new Date(y, m - 1, d);
};
const utc = (day: string) => {
  const [y, m, d] = parts(day);
  return Date.UTC(y, m - 1, d);
};

export const add = (day: string, n: number) => {
  const d = local(day);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
/** Whole days from b to a. */
export const diff = (a: string, b: string) => Math.round((utc(a) - utc(b)) / 864e5);
export const monday = (day: string) => add(day, -((local(day).getDay() + 6) % 7));
export const nice = (day: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) =>
  local(day).toLocaleDateString('en', options);
/** A Notion date is a plain day or a moment in time. A moment counts on the viewer's own day. */
export const dayOf = (value: string) => (value.length > 10 ? ymd(new Date(value)) : value);
