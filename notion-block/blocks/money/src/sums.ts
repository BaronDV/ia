/** The sums. Money is counted in centavos here, so nothing is lost to rounding. */
import type { Cutoff, Moved } from './paydays';

/** One line of someone's plan. It counts from and until a cutoff, so changing it never changes the past. */
export type Kind = 'Pay' | 'Bill' | 'Saving' | 'Limit' | 'Payday';
export type Line = { id: string; name: string; kind: Kind; amount: number; cutoff: string; from: string; until: string; /** For Payday: the day the money really comes. */ day: string; made: string };
/** Something one person bought. `bill` is the line of the plan it pays. */
export type Spent = { id: string; name: string; amount: number; day: string; category: string; bill: string; made: string };
/** Something for both. Split means half each. Otherwise it's a treat from whoever paid. */
export type Shared = { id: string; name: string; me: number; other: number; split: boolean; settled: boolean; day: string; category: string; made: string };

export const BOTH = 'Both';
export const OTHER = 'Other';
const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);

/* ---------- The plan ---------- */
export const applies = (l: Line, key: string) => (l.cutoff === BOTH || !l.cutoff || l.cutoff === (key.endsWith('10') ? '10th' : '25th')) && (!l.from || l.from <= key) && (!l.until || l.until >= key);
/** Made for this cutoff alone, such as a bonus. */
export const onlyFor = (l: Line, key: string) => l.from === key && l.until === key;
export const planned = (lines: Line[], kind: Kind, key: string) => lines.filter((l) => l.kind === kind && applies(l, key)).sort((a, b) => a.made.localeCompare(b.made));
/** The pay for a cutoff: the one made for it alone, or else the newest. */
export function payOf(lines: Line[], key: string) {
  const all = planned(lines, 'Pay', key);
  return all.find((l) => onlyFor(l, key)) ?? all.sort((a, b) => b.from.localeCompare(a.from))[0];
}
export const movedIn = (lines: Line[]): Moved => Object.fromEntries(lines.filter((l) => l.kind === 'Payday' && l.from && l.day).map((l) => [l.from, l.day]));

/* ---------- What counts ---------- */
/** My part. In a split, an odd centavo stays with whoever paid more. */
export function share(s: Pick<Shared, 'me' | 'other' | 'split'>) {
  const all = s.me + s.other;
  return !s.split ? s.me : s.me > s.other ? Math.ceil(all / 2) : Math.floor(all / 2);
}
/** What the other one owes me. Below zero, I owe them. */
export const owed = (all: Shared[]) => sum(all.filter((s) => s.split && !s.settled).map((s) => s.me - share(s)));

export type Bill = { line: Line; paid?: Spent };
export type Sums = {
  pay: number | null;
  bills: Bill[];
  savings: Bill[];
  /** Everything but the bills and savings in the plan. */
  spent: number;
  /** What the pay leaves for that, before anything is spent. */
  free: number | null;
  left: number | null;
  categories: [name: string, amount: number][];
  limits: { line: Line; used: number }[];
};
export const within = (day: string, c: Cutoff) => day >= c.from && day <= c.to;
export function add(c: Cutoff, lines: Line[], spending: Spent[], shared: Shared[]): Sums {
  const mine = spending.filter((s) => within(s.day, c));
  const taken = new Set<string>();
  const tick = (line: Line): Bill => {
    const paid = mine.find((s) => s.bill === line.id && !taken.has(s.id));
    if (paid) taken.add(paid.id);
    return { line, ...(paid && { paid }) };
  };
  const bills = planned(lines, 'Bill', c.key).map(tick);
  const savings = planned(lines, 'Saving', c.key).map(tick);
  const fixed = sum([...bills, ...savings].map((b) => b.paid?.amount ?? b.line.amount));
  const by = new Map<string, number>();
  const count = (name: string, amount: number) => amount && by.set(name || OTHER, (by.get(name || OTHER) ?? 0) + amount);
  for (const s of mine) if (!taken.has(s.id)) count(s.category, s.amount);
  for (const s of shared) if (within(s.day, c)) count(s.category, share(s));
  const spent = sum([...by.values()]);
  const pay = payOf(lines, c.key)?.amount ?? null;
  const free = pay === null ? null : pay - fixed;
  return {
    pay,
    bills,
    savings,
    spent,
    free,
    left: free === null ? null : free - spent,
    categories: [...by].sort((a, b) => b[1] - a[1]),
    limits: planned(lines, 'Limit', c.key).map((line) => ({ line, used: by.get(line.name) ?? 0 })),
  };
}
/** What's left for each day, in whole pesos, so the last day isn't short. */
export const perDay = (left: number, days: number) => Math.max(0, Math.floor(left / 100 / Math.max(1, days)) * 100);

/* ---------- Changing the plan ---------- */
/**
 * How to change a line from this cutoff on. One that was made in this cutoff changes in place. An older one ends with
 * the cutoff before, and a new one takes over. Without `values` it just ends.
 */
export function revise(l: Line, key: string, before: string, madeIn: string, values?: Partial<Line>): { change?: Partial<Line>; add?: Omit<Line, 'id' | 'made'>; remove?: true } {
  const fresh = (l.from || madeIn) >= key;
  if (!values) return fresh ? { remove: true } : { change: { until: before } };
  if (fresh || (values.amount ?? l.amount) === l.amount && (values.cutoff ?? l.cutoff) === l.cutoff) return { change: values };
  const { id: _id, made: _made, ...rest } = l;
  return { change: { until: before }, add: { ...rest, ...values, from: key } };
}

/* ---------- Words ---------- */
export const money = (centavos: number, sign = '₱') => `${centavos < 0 ? '−' : ''}${sign}${(Math.abs(centavos) / 100).toLocaleString('en', { minimumFractionDigits: centavos % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
/** An amount as someone types it: 1,250.50, or with the sign in front. NaN when it isn't one. */
export function typed(text: string) {
  const plain = text.replace(/[₱,\s]/g, '');
  return /^(\d+\.?\d{0,2}|\.\d{1,2})$/.test(plain) ? Math.round(Number(plain) * 100) : NaN;
}

/** What someone buys most, to log again in one tap: the same name and category, at the price of last time. */
export function often(spending: Spent[], most = 4) {
  const all = new Map<string, { last: Spent; times: number }>();
  for (const s of spending) {
    // Without a name of its own, it goes by its category.
    if (s.bill || !s.name || s.name === s.category) continue;
    const key = `${s.name.toLowerCase()} ${s.category}`;
    const one = all.get(key) ?? { last: s, times: 0 };
    one.times++;
    if (`${s.day}${s.made}` > `${one.last.day}${one.last.made}`) one.last = s;
    all.set(key, one);
  }
  return [...all.values()].filter((one) => one.times > 1).sort((a, b) => b.times - a.times || b.last.day.localeCompare(a.last.day)).slice(0, most).map((one) => one.last);
}
