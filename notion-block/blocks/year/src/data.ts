/** One person's year, and the little they see of the other one's. */
import { NotionDataSource } from '@notionhq/custom-blocks/data-sources';
import type { DataSourceQueryItem } from '@notionhq/custom-blocks/data-sources';
import type { NotionPagePropertyWrites } from '@notionhq/custom-blocks/pages';
import { date, idOf, onDay, text, title, words } from '../../today/src/data';
import { add, dayOf, monday, nice, today } from '../../today/src/dates';
import { made, state, table, ticked } from '../../money/src/rows';
import { MILESTONE, STEP, TRIP, writeCounts, type Counts, type Goal, type Logged, type Saved, type Step, type Trip, type World } from './goals';
import type { Item } from './plans';
import type { Known } from './categories';
import { ACTIVITY, EXERCISE, LIFT, SESSION, sessionOn, type GymRow } from './gym';

let changed = () => {};
const tell = () => changed();

/* ---------- Reading ---------- */
const number = (item: DataSourceQueryItem, key: string) => {
  const p = item.data.getPropertyByKey(key);
  return p?.type === 'number' ? p.number : null;
};
const link = (item: DataSourceQueryItem, key: string) => {
  const p = item.data.getPropertyByKey(key);
  return p?.type === 'relation' ? (p.relation?.[0]?.id ?? '') : '';
};
const toGoal = (item: DataSourceQueryItem): Goal => ({
  id: idOf(item),
  name: text(item, 'name').trim(),
  area: text(item, 'area') || 'Other',
  type: text(item, 'type'),
  target: number(item, 'target') ?? 0,
  unit: text(item, 'unit'),
  why: text(item, 'why').trim(),
  start: date(item, 'start'),
  end: date(item, 'end'),
  counts: text(item, 'counts').trim(),
});
const toLogged = (item: DataSourceQueryItem): Logged => ({ id: idOf(item), goal: link(item, 'resolution'), amount: number(item, 'amount'), day: date(item, 'date') || dayOf(made(item)), made: made(item) });
const toStep = (item: DataSourceQueryItem): Step => ({ id: idOf(item), name: text(item, 'name').trim(), kind: text(item, 'kind') || STEP, goal: link(item, 'goal'), due: date(item, 'due'), done: ticked(item, 'done'), doneOn: date(item, 'doneOn'), at: number(item, 'at') ?? 0, reward: text(item, 'reward').trim(), made: made(item) });
const toSaved = (item: DataSourceQueryItem): Saved => ({ id: idOf(item), name: text(item, 'name').trim(), amount: Math.round((number(item, 'amount') ?? 0) * 100), day: date(item, 'day') || dayOf(made(item)) });
type Review = { id: string; date: string; focus: string; well: string; blocked: string };
type Words = { id: string; year: string; word: string; help: string };
const toWords = (item: DataSourceQueryItem): Words => ({ id: idOf(item), year: text(item, 'year'), word: text(item, 'word').trim(), help: text(item, 'help').trim() });

const goalRows = table<Goal>('goals', toGoal, tell);
const logRows = table<Logged>('entries', toLogged, tell);
const stepRows = table<Step>('steps', toStep, tell);
const reviewRows = table<Review>('reviews', (item) => ({ id: idOf(item), date: date(item, 'date'), focus: text(item, 'focus'), well: text(item, 'well'), blocked: text(item, 'blocked') }), tell);
const mine = { words: table<Words>('year_plan', toWords, tell), savings: table<Saved>('savings', toSaved, tell), lines: table<{ id: string; name: string }>('saving_lines', (item) => ({ id: idOf(item), name: text(item, 'name').trim() }), tell) };
const theirs = {
  goals: table<Goal>('other_goals', toGoal, tell),
  log: table<Logged>('other_entries', toLogged, tell),
  steps: table<Step>('other_steps', toStep, tell),
  words: table<Words>('other_plan', toWords, tell),
  savings: table<Saved>('other_savings', toSaved, tell),
};
const tripRows = table<Trip>(
  'trips',
  (item) => ({ id: idOf(item), name: text(item, 'name').trim(), kind: text(item, 'kind'), month: date(item, 'month'), from: date(item, 'from'), until: date(item, 'until'), budget: number(item, 'budget') ?? 0, done: ticked(item, 'done'), made: made(item) }),
  tell,
);
const itemRows = table<Item>('trip_items', (item) => ({ id: idOf(item), name: text(item, 'name').trim(), trip: link(item, 'trip'), who: text(item, 'who'), due: date(item, 'due'), cost: number(item, 'cost') ?? 0, done: ticked(item, 'done'), made: made(item) }), tell);
const gymRows = table<GymRow>(
  'gym',
  (item) => ({ id: idOf(item), name: text(item, 'name').trim(), kind: text(item, 'kind'), session: text(item, 'session'), order: number(item, 'order') ?? 0, sets: number(item, 'sets') ?? 0, reps: text(item, 'reps').trim(), weight: number(item, 'weight') ?? 0, day: date(item, 'day'), how: text(item, 'how').trim(), made: made(item) }),
  tell,
);
const ready = (goals: Goal[]) => goals.filter((g) => g.name && g.type && g.target > 0 && g.start && g.end);
export const goals = () => ready(goalRows.rows());
export const steps = stepRows.rows;
export const trips = () => tripRows.rows().filter((t) => t.name);
export const items = () => itemRows.rows().filter((i) => i.name);
export const savingNames = () => [...new Set(mine.lines.rows().map((l) => l.name).filter(Boolean))];
export const world = (): World => ({
  me: { goals: goals(), log: logRows.rows(), savings: mine.savings.rows() },
  other: { goals: ready(theirs.goals.rows()), log: theirs.log.rows(), savings: theirs.savings.rows() },
  trips: trips(),
  steps: steps(),
  savingNames: savingNames(),
  today: today(),
});
export const gym = () => gymRows.rows().filter((r) => r.name);
/** Everything the categories look at. */
export const known = (): Known => ({ w: world(), items: items(), gym: gym(), me: who.me, other: who.other });
const thisYear = (all: Words[]) => all.find((w) => w.year === today().slice(0, 4));
export const word = () => thisYear(mine.words.rows())?.word ?? '';
/** What the other one wrote about how I can help. */
export const help = () => thisYear(theirs.words.rows())?.help ?? '';
export const theirSteps = () => theirs.steps.rows().filter((s) => s.kind !== MILESTONE && !s.done && s.name);
export const theirGoal = (id: string) => theirs.goals.rows().find((g) => g.id === id)?.name ?? '';
/** Who the page is for. The first column of each list of steps says so, such as “A’s steps”. */
export const who = { me: '', other: '' };

export const opening = () => state.waiting.size > 0 && state.wrong.size === 0;
export function watch(onChange: () => void) {
  changed = onChange;
  const since = `${today().slice(0, 4)}-01-01`;
  const savings = (key: string) => ({ filter: { key, select: { equals: 'Savings' } } });
  goalRows.follow('all');
  logRows.follow('this year', { filter: { key: 'date', date: { onOrAfter: since } }, sorts: [{ key: 'date', direction: 'descending' }] });
  stepRows.follow('all');
  reviewRows.follow('newest', { sorts: [{ key: 'date', direction: 'descending' }] });
  mine.words.follow('all');
  mine.savings.follow('all', savings('category'));
  mine.lines.follow('all', { filter: { key: 'kind', select: { equals: 'Saving' } } });
  tripRows.follow('all');
  itemRows.follow('all');
  for (const kind of [EXERCISE, ACTIVITY]) gymRows.follow(kind, { filter: { key: 'kind', select: { equals: kind } } });
  gymRows.follow('lately', { filter: { key: 'day', date: { onOrAfter: add(today(), -180) } }, sorts: [{ key: 'day', direction: 'descending' }] });
  theirs.goals.follow('all');
  theirs.log.follow('this year', { filter: { key: 'date', date: { onOrAfter: since } } });
  theirs.steps.follow('open', { filter: { key: 'done', checkbox: { equals: false } } });
  theirs.words.follow('all');
  theirs.savings.follow('all', savings('category'));
  for (const [key, source] of [['me', 'steps'], ['other', 'other_steps']] as const)
    NotionDataSource.fromKey(source).subscribe((binding) => {
      if (binding.status === 'error' || binding.type !== 'available') return;
      who[key] = (/^(.+)[’']s steps$/i.exec(binding.getPropertyByKey('name')?.name ?? '') ?? [])[1] ?? '';
      changed();
    });
}

/* ---------- Writing ---------- */
const pick = (name: string) => ({ type: 'select' as const, select: { name } });
const day = (value: string) => (value ? onDay(value) : { type: 'date' as const, date: null });
const tick = (checkbox: boolean) => ({ type: 'checkbox' as const, checkbox });
const to = (id: string) => ({ type: 'relation' as const, relation: id ? [{ id }] : [] });
const count = (value: number) => ({ type: 'number' as const, number: value });
const stamp = () => new Date().toISOString();

/* ---------- The log ---------- */
export const logNow = (g: Goal, amount: number | null, on = today()) =>
  logRows.add({ goal: g.id, amount, day: on, made: stamp() }, { entry: title(g.name), resolution: to(g.id), date: onDay(on), ...(amount !== null && { amount: count(amount) }) });
/** Unlinks it too, so the sums in Notion stop counting it. */
export async function unlog(id: string) {
  const row = logRows.rows().find((e) => e.id === id);
  await logRows.remove(id);
  if (row) await logRows.change(id, {}, { resolution: to('') });
}
export async function relog(id: string, goal: string) {
  await logRows.putBack(id);
  await logRows.change(id, { goal }, { resolution: to(goal) });
}
export const logOf = (goal: string) => logRows.rows().filter((e) => e.goal === goal).sort((a, b) => `${b.day}${b.made}`.localeCompare(`${a.day}${a.made}`));

/* ---------- Steps ---------- */
const stepWrites = (s: Partial<Step>): NotionPagePropertyWrites => ({
  ...(s.name !== undefined && { name: title(s.name) }),
  ...(s.kind !== undefined && { kind: pick(s.kind) }),
  ...(s.goal !== undefined && { goal: to(s.goal) }),
  ...(s.due !== undefined && { due: day(s.due) }),
  ...(s.done !== undefined && { done: tick(s.done) }),
  ...(s.doneOn !== undefined && { doneOn: day(s.doneOn) }),
  ...(s.at !== undefined && { at: count(s.at) }),
  ...(s.reward !== undefined && { reward: words(s.reward) }),
});
export function addStep(values: Pick<Step, 'name' | 'goal'> & Partial<Step>) {
  const sent = { kind: STEP, ...values };
  return stepRows.add({ due: '', done: false, doneOn: '', at: 0, reward: '', made: stamp(), ...sent }, stepWrites({ ...sent, due: sent.due || undefined }));
}
export const changeStep = (s: Step, values: Partial<Step>) => stepRows.change(s.id, values, stepWrites(values));
export const finishStep = (s: Step, done: boolean) => changeStep(s, { done, doneOn: done ? today() : '' });
export const removeStep = stepRows.remove;
export const bringBack = stepRows.putBack;

/* ---------- Trips ---------- */
const tripWrites = (t: Partial<Trip>): NotionPagePropertyWrites => ({
  ...(t.name !== undefined && { name: title(t.name) }),
  ...(t.kind !== undefined && { kind: pick(t.kind) }),
  ...(t.month !== undefined && { month: day(t.month) }),
  ...(t.from !== undefined && { from: day(t.from) }),
  ...(t.until !== undefined && { until: day(t.until) }),
  ...(t.budget !== undefined && { budget: t.budget ? count(t.budget) : { type: 'number' as const, number: null } }),
  ...(t.done !== undefined && { done: tick(t.done) }),
});
export function addTrip(values: Pick<Trip, 'name'> & Partial<Trip>) {
  const sent = { kind: TRIP, ...values };
  return tripRows.add({ month: '', from: '', until: '', budget: 0, done: false, made: stamp(), ...sent }, tripWrites({ ...sent, month: sent.month || undefined, from: sent.from || undefined, until: sent.until || undefined, budget: sent.budget || undefined }));
}
export const changeTrip = (t: Trip, values: Partial<Trip>) => tripRows.change(t.id, values, tripWrites(values));
const itemWrites = (i: Partial<Item>): NotionPagePropertyWrites => ({
  ...(i.name !== undefined && { name: title(i.name) }),
  ...(i.trip !== undefined && { trip: to(i.trip) }),
  ...(i.who !== undefined && { who: pick(i.who) }),
  ...(i.due !== undefined && { due: day(i.due) }),
  ...(i.cost !== undefined && { cost: i.cost ? count(i.cost) : { type: 'number' as const, number: null } }),
  ...(i.done !== undefined && { done: tick(i.done) }),
});
export function addItem(values: Pick<Item, 'name' | 'trip' | 'who'> & Partial<Item>) {
  return itemRows.add({ due: '', cost: 0, done: false, made: stamp(), ...values }, itemWrites({ ...values, due: values.due || undefined, cost: values.cost || undefined }));
}
export const changeItem = (i: Item, values: Partial<Item>) => itemRows.change(i.id, values, itemWrites(values));
export const removeItem = itemRows.remove;
export const bringItemBack = itemRows.putBack;

/* ---------- The gym ---------- */
export const addLift = (line: GymRow, session: string, weight: number) =>
  gymRows.add({ name: line.name, kind: LIFT, session, order: line.order, sets: 0, reps: '', weight, day: today(), how: '', made: stamp() }, { name: title(line.name), kind: pick(LIFT), session: pick(session), order: count(line.order), day: onDay(today()), ...(weight > 0 && { weight: count(weight) }) });
export const setWeight = (lift: GymRow, weight: number) => gymRows.change(lift.id, { weight }, { weight: weight > 0 ? count(weight) : { type: 'number', number: null } });
export const removeLift = gymRows.remove;
/** Counts the day for the goal first, so a save that fails can simply be tried again. */
export async function finishSession(goal: Goal | undefined, session: string, on = today()) {
  const made = goal && !logOf(goal.id).some((e) => e.day === on) ? await logNow(goal, null, on) : '';
  if (sessionOn(gym(), on)) return async () => {};
  const row = await gymRows.add({ name: `Session ${session}`, kind: SESSION, session, order: 0, sets: 0, reps: '', weight: 0, day: on, how: '', made: stamp() }, { name: title(`Session ${session}`), kind: pick(SESSION), session: pick(session), day: onDay(on) });
  return async () => {
    await gymRows.remove(row);
    if (made) await unlog(made);
  };
}

/* ---------- Goals ---------- */
export const setCounts = (g: Goal, counts: Counts) => goalRows.change(g.id, { counts: writeCounts(counts) }, { counts: words(writeCounts(counts)) });
/** One number for a joint goal, on both lists. */
export const setTarget = (mineGoal: Goal, theirGoal: Goal, target: number) => Promise.all([goalRows.change(mineGoal.id, { target }, { target: count(target) }), theirs.goals.change(theirGoal.id, { target }, { target: count(target) })]);

/* ---------- The check-in ---------- */
export const reviewOf = (mon: string) => reviewRows.rows().find((v) => v.date >= mon && v.date <= add(mon, 6));
/** A week is closed once it has a focus for the next one. Today's review saves the same. */
export const closed = (mon: string) => !!reviewOf(mon);
export const focus = () => {
  const mon = monday(today());
  return reviewRows.rows().filter((v) => v.focus && v.date >= add(mon, -7) && v.date < add(mon, 7)).sort((a, b) => b.date.localeCompare(a.date))[0]?.focus ?? '';
};
let saving: Promise<unknown> = Promise.resolve();
/** One after the other, so the first save makes the review and the rest change it. */
export function saveReview(mon: string, values: Partial<Omit<Review, 'id' | 'date'>>) {
  const sent = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, words(value)]));
  const run = saving.then(() => {
    const before = reviewOf(mon);
    if (before) return reviewRows.change(before.id, values, sent);
    return reviewRows.add({ date: mon, focus: '', well: '', blocked: '', ...values }, { week: title(`Week of ${nice(mon)}`), date: onDay(mon), ...sent });
  });
  saving = run.catch(() => {});
  return run;
}
