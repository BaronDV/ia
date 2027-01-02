/** One person's expenses, plan and what they share, and the saves that go back to them. */
import { dayOf, today } from '../../today/src/dates';
import { cutoff, cutoffOf, nextKey, previousKey, usual, type Which } from './paydays';
import { names, options, planIn, sharedIn, spendingIn, state, writes } from './rows';
import { BOTH, add as addUp, movedIn, onlyFor, payOf, revise, type Kind, type Line, type Shared, type Spent } from './sums';

let changed = () => {};
const tell = () => changed();
export const spending = spendingIn('spending', tell);
export const shared = sharedIn('shared', tell);
const plan = planIn('budget', tell);
export const lines = plan.rows;
export let who = { me: '', other: '' };
export const BILLS = 'Bills';
export const SAVINGS = 'Savings';
const KINDS = ['Food', 'Groceries', 'Transport', 'Dates', 'Shopping', 'Health', 'Fun', 'Family', 'Home', 'Other'];
let kinds = { names: KINDS };
/** What you can choose. Bills and savings have their own place. */
export const categories = () => kinds.names.filter((name) => name !== BILLS && name !== SAVINGS);
export const opening = () => state.waiting.size > 0 && state.wrong.size === 0;

export function watch(onChange: () => void) {
  changed = onChange;
  who = names(tell);
  kinds = options('spending', 'category', KINDS, tell);
  plan.follow('all');
  shared.follow('all', { sorts: [{ key: 'day', direction: 'descending' }] });
  spending.watch();
}

/* ---------- Cutoffs ---------- */
export const moved = () => movedIn(lines());
export const now = () => cutoffOf(today(), moved());
export const at = (key: string) => cutoff(key, moved());
export const sums = (key: string) => addUp(at(key), lines(), spending.rows(), shared.rows());
/** Something happened in a cutoff that isn't the newest, so Notion may need to send it first. */
export const look = (key: string) => spending.look(at(key).from, at(key).to);

/* ---------- Expenses ---------- */
export type Entry = { name: string; amount: number; category: string; day: string };
const named = (e: { name: string; category: string }) => e.name.trim() || e.category;
const stamp = () => new Date().toISOString();
export function spend(e: Entry, bill = '') {
  const values = { name: named(e), amount: e.amount, day: e.day, category: e.category, bill };
  return spending.add({ ...values, made: stamp() }, writes({ ...values, bill: bill || undefined }));
}
export const respend = (s: Spent, e: Entry) => {
  const values = { name: named(e), amount: e.amount, day: e.day, category: e.category };
  return spending.change(s.id, values, writes(values));
};
export type Both = Entry & { split: boolean; paid: 'me' | 'other' };
const parts = (e: Both) => ({ name: named(e), me: e.paid === 'me' ? e.amount : 0, other: e.paid === 'me' ? 0 : e.amount, split: e.split, day: e.day, category: e.category });
export const shareOut = (e: Both) => shared.add({ ...parts(e), settled: false, made: stamp() }, writes(parts(e)));
export const reshare = (s: Shared, e: Both) => shared.change(s.id, parts(e), writes(parts(e)));
/** Marks everything you split until now. Gives a way to take it back. */
export function settle(on: Shared[], settled = true): Promise<unknown> {
  return Promise.all(on.map((s) => shared.change(s.id, { settled }, writes({ settled }))));
}

/* ---------- The plan ---------- */
export const addLine = (values: Partial<Line> & { kind: Kind; name: string; amount: number }) => {
  const line = { cutoff: BOTH, from: '', until: '', day: '', ...values };
  return plan.add({ ...line, made: stamp() }, writes({ ...line, from: line.from || undefined, until: line.until || undefined, day: line.day || undefined }));
};
const madeIn = (l: Line) => cutoffOf(dayOf(l.made), moved()).key;
/** Changes a line from now on. Cutoffs that are over keep what they had. Without `values`, the line ends. */
export async function changeLine(l: Line, values?: Partial<Line>) {
  const { key } = now();
  const { change, add, remove } = revise(l, key, previousKey(key), madeIn(l), values);
  if (remove) return plan.remove(l.id);
  await Promise.all([change && plan.change(l.id, change, writes(change)), add && addLine(add)]);
}
/** The lines that count from now on. */
export const standing = (kind: Kind) => lines().filter((l) => l.kind === kind && !l.until).sort((a, b) => a.made.localeCompare(b.made));
export const usualPay = (which: Which) => standing('Pay').find((l) => l.cutoff === which || l.cutoff === BOTH);
export function setPay(which: Which, amount: number | null) {
  const line = usualPay(which);
  if (line && line.amount === amount) return Promise.resolve();
  if (amount === null) return line ? changeLine(line) : Promise.resolve();
  if (line && line.cutoff === which) return changeLine(line, { amount });
  return addLine({ kind: 'Pay', name: `Pay on the ${which}`, amount, cutoff: which });
}

/** Another amount or another day, for one cutoff alone. */
export async function setOnce(key: string, amount: number | null, day: string) {
  const only = { from: key, until: key };
  const pay = lines().find((l) => l.kind === 'Pay' && onlyFor(l, key));
  const normal = payOf(lines().filter((l) => l !== pay), key)?.amount ?? null;
  const moves = lines().find((l) => l.kind === 'Payday' && onlyFor(l, key));
  const jobs: Promise<unknown>[] = [];
  if (amount === normal || amount === null) pay && jobs.push(plan.remove(pay.id));
  else if (!pay) jobs.push(addLine({ kind: 'Pay', name: 'Pay this time', amount, cutoff: at(key).which, ...only }));
  else if (pay.amount !== amount) jobs.push(plan.change(pay.id, { amount }, writes({ amount })));
  if (day === usual(key)) moves && jobs.push(plan.remove(moves.id));
  else if (!moves) jobs.push(addLine({ kind: 'Payday', name: 'Payday', amount: 0, cutoff: at(key).which, day, ...only }));
  else if (moves.day !== day) jobs.push(plan.change(moves.id, { day }, writes({ day })));
  await Promise.all(jobs);
}
/** The days a payday can move to without passing the ones around it. */
export const room = (key: string) => ({ min: at(previousKey(key)).from, max: at(nextKey(key)).from });
