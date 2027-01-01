/** Live rows from the connected databases, and the saves that go back to them. */
import { NotionDataSource } from '@notionhq/custom-blocks/data-sources';
import type { DataSourceQueryItem } from '@notionhq/custom-blocks/data-sources';
import { createPage } from '@notionhq/custom-blocks/pages';
import type { NotionPagePropertyWrites } from '@notionhq/custom-blocks/pages';
import { HABIT, isReady, type Entry, type Resolution } from './calc';
import { add, dayOf, nice, today } from './dates';

export type Review = { id: string; date: string; focus: string; well: string; blocked: string };
export type PlanKey = 'proud' | 'leave' | 'us' | 'good' | 'word' | 'help';
const PLAN_KEYS: PlanKey[] = ['proud', 'leave', 'us', 'good', 'word', 'help'];
export type Plan = Record<PlanKey, string> & { id: string; done: boolean };
export type Together = { id: string; name: string; month: string; done: boolean };
type Pending = Entry & { seenBy?: number };

export const state = {
  /** Filled in and ready to track. */
  resolutions: [] as Resolution[],
  /** Everything with a name, including those that still need a target or dates. */
  goals: [] as Resolution[],
  reviews: [] as Review[],
  reviewsLoaded: false,
  /** This year's plan. */
  plan: null as Plan | null,
  planReady: false,
  /** False when there is no plan database to use, and the app leaves planning out. */
  planOn: false,
  /** The list shared with someone else, when one is connected. */
  together: [] as Together[],
  togetherOn: false,
  loaded: false,
  error: '',
  /** Resolutions with more entries than Notion will send. */
  partial: new Set<string>(),
};

const MAX_ROWS = 999;
const logSource = () => NotionDataSource.fromKey('log');

/* ---------- Reading ---------- */
export const idOf = (item: DataSourceQueryItem) => item.page.target.pageId;
const plain = (items: { plainText?: string }[] | null) => (items ?? []).map((t) => t.plainText ?? '').join('');

export function text(item: DataSourceQueryItem, key: string) {
  const p = item.data.getPropertyByKey(key);
  if (p?.type === 'title') return plain(p.title);
  if (p?.type === 'rich_text') return plain(p.richText);
  if (p?.type === 'select') return p.select?.name ?? '';
  return '';
}
function number(item: DataSourceQueryItem, key: string) {
  const p = item.data.getPropertyByKey(key);
  return p?.type === 'number' ? p.number : null;
}
const checked = (item: DataSourceQueryItem, key: string) => {
  const p = item.data.getPropertyByKey(key);
  return p?.type === 'checkbox' && p.checkbox === true;
};
export function date(item: DataSourceQueryItem, key: string) {
  const p = item.data.getPropertyByKey(key);
  return p?.type === 'date' && p.date ? dayOf(p.date.start) : '';
}

/* ---------- Errors ---------- */
type Failure = { code: string; message: string };
const FIX: Record<string, string> = {
  grant_required: 'This app needs your OK to use your databases. Choose Review access, then allow it.',
  permission_denied: "Your Notion account can't make that change. Ask for edit access to the tracker.",
  operation_not_allowed: "Your workspace doesn't allow that here.",
  unmapped_data_source: "This app isn't connected to your databases yet. Open its settings and choose Data access.",
  unmapped_property: 'A column this app needs is missing. Open its settings and choose Data access.',
  data_source_inaccessible: "Your Notion account can't open one of the tracker's databases.",
};
export class SaveError extends Error {
  /** Notion didn't say whether the save worked. */
  unclear: boolean;
  constructor(failure: Failure) {
    const unclear = ['request_timeout', 'request_disposed', 'create_page_failed', 'update_page_failed'].includes(failure.code);
    super(
      unclear
        ? "Notion didn't confirm that. Check your entries before you try again."
        : (FIX[failure.code] ?? "That didn't save. Try again."),
    );
    this.unclear = unclear;
  }
}
export function explain(failure: Failure) {
  console.error(`${failure.code}: ${failure.message}`);
  return FIX[failure.code] ?? "Your tracker didn't load. Close this page and open it again.";
}

/* ---------- Live updates ---------- */
let changed = () => {};
/** Rows as Notion last sent them, for each resolution. */
const rows = new Map<string, Entry[]>();
const waiting = new Map<string, Entry[]>();
const stops = new Map<string, () => void>();
/** Entries saved or removed here that Notion's rows don't show yet. */
const added = new Map<string, Pending[]>();
const removed = new Set<string>();
const saving = new Map<string, number>();

export function entriesOf(id: string): Entry[] {
  const known = rows.get(id) ?? [];
  const ids = new Set(known.map((e) => e.id));
  return [...(added.get(id) ?? []).filter((e) => !ids.has(e.id)), ...known].filter((e) => !removed.has(e.id));
}

function receive(id: string, entries: Entry[]) {
  // A row can arrive before its save is confirmed. Hold it, so it isn't counted twice.
  if (saving.get(id)) return void waiting.set(id, entries);
  rows.set(id, entries);
  const ids = new Set(entries.map((e) => e.id));
  added.set(id, (added.get(id) ?? []).filter((e) => !ids.has(e.id)));
}
function begin(id: string) {
  saving.set(id, (saving.get(id) ?? 0) + 1);
}
function finish(id: string) {
  saving.set(id, (saving.get(id) ?? 1) - 1);
  const held = waiting.get(id);
  if (!saving.get(id) && held) {
    waiting.delete(id);
    receive(id, held);
  }
}

function watchLog(r: Resolution) {
  if (stops.has(r.id)) return;
  stops.set(
    r.id,
    logSource()
      .createQuery({
        filter: { key: 'resolution', relation: { contains: r.id } },
        sorts: [{ key: 'date', direction: 'descending' }],
      })
      .subscribe({
        limit: MAX_ROWS,
        onSnapshot(snapshot) {
          if (snapshot.status === 'error') state.error = explain(snapshot.error);
          if (snapshot.status === 'success') {
            receive(
              r.id,
              snapshot.items.map((item) => ({
                id: idOf(item),
                amount: number(item, 'amount'),
                day: date(item, 'date') || dayOf(item.data.createdTime ?? new Date().toISOString()),
              })),
            );
            if (snapshot.hasMore) state.partial.add(r.id);
            else state.partial.delete(r.id);
          }
          settle();
        },
      }),
  );
}
let listed = false;
function settle() {
  state.loaded = listed && state.resolutions.every((r) => rows.has(r.id) || waiting.has(r.id));
  changed();
}

export function watch(onChange: () => void) {
  changed = onChange;
  NotionDataSource.fromKey('resolutions')
    .createQuery()
    .subscribe({
      limit: 50,
      onSnapshot(snapshot) {
        if (snapshot.status === 'error') state.error = explain(snapshot.error);
        if (snapshot.status === 'success') {
          listed = true;
          state.error = '';
          state.goals = snapshot.items
            .map((item) => ({
              item,
              r: {
                id: idOf(item),
                name: text(item, 'name'),
                area: text(item, 'area'),
                type: text(item, 'type'),
                target: number(item, 'target') ?? 0,
                unit: text(item, 'unit'),
                why: text(item, 'why'),
                start: date(item, 'start'),
                end: date(item, 'end'),
              },
            }))
            .filter(({ r }) => r.name)
            .sort((a, b) => (a.item.data.createdTime ?? '').localeCompare(b.item.data.createdTime ?? ''))
            .map(({ r }) => r);
          state.resolutions = state.goals.filter(isReady);
          const ids = new Set(state.resolutions.map((r) => r.id));
          for (const [id, stop] of stops) if (!ids.has(id)) (stop(), stops.delete(id), rows.delete(id));
          state.resolutions.forEach(watchLog);
        }
        settle();
      },
    });
  NotionDataSource.fromKey('reviews')
    .createQuery({ sorts: [{ key: 'date', direction: 'descending' }] })
    .subscribe({
      limit: 10,
      onSnapshot(snapshot) {
        // Today still works without the reviews, so a problem here stays quiet.
        if (snapshot.status !== 'success') return;
        state.reviewsLoaded = true;
        state.reviews = snapshot.items.map((item) => ({
          id: idOf(item),
          date: date(item, 'date'),
          focus: text(item, 'focus'),
          well: text(item, 'well'),
          blocked: text(item, 'blocked'),
        }));
        changed();
      },
    });
  NotionDataSource.fromKey('plan')
    .createQuery()
    .subscribe({
      limit: 20,
      onSnapshot(snapshot) {
        if (snapshot.status === 'error') state.planOn = false;
        else if (snapshot.status === 'success') {
          state.planOn = true;
          const item = snapshot.items.find((row) => text(row, 'year') === today().slice(0, 4));
          if (item) state.plan = { id: idOf(item), done: checked(item, 'done'), ...(Object.fromEntries(PLAN_KEYS.map((key) => [key, text(item, key)])) as Record<PlanKey, string>) };
          // Rows sent before a first save finished don't mean the plan is gone.
          else if (!planSaved) state.plan = null;
        } else return;
        state.planReady = true;
        changed();
      },
    });
  NotionDataSource.fromKey('together')
    .createQuery()
    .subscribe({
      limit: 200,
      onSnapshot(snapshot) {
        if (snapshot.status === 'error') state.togetherOn = false;
        else if (snapshot.status === 'success') {
          state.togetherOn = true;
          state.together = snapshot.items
            .filter((item) => text(item, 'name'))
            .sort((a, b) => (a.data.createdTime ?? '').localeCompare(b.data.createdTime ?? ''))
            .map((item) => ({ id: idOf(item), name: text(item, 'name'), month: date(item, 'month'), done: checked(item, 'done') }));
        } else return;
        changed();
      },
    });
}

/* ---------- Saving ---------- */
export const title = (value: string) => ({ type: 'title' as const, title: [{ plainText: value }] });
export const words = (value: string) => ({ type: 'rich_text' as const, richText: value ? [{ plainText: value }] : [] });
export const onDay = (value: string) => ({ type: 'date' as const, date: { start: value } });

/** Adds a row, or changes the one with this ID. Answers with the row's ID. */
export async function put(source: string, id: string | null, properties: NotionPagePropertyWrites) {
  const parent = NotionDataSource.fromKey(source);
  try {
    if (id) {
      const result = await parent.page(id).updateByKey({ properties });
      if (result.status === 'error') throw new SaveError(result.error);
      return id;
    }
    const result = await createPage({ parent, properties });
    if (result.status === 'error') throw new SaveError(result.error);
    return result.page.target.pageId;
  } catch (error) {
    throw error instanceof SaveError ? error : new SaveError({ code: 'create_page_failed', message: String(error) });
  }
}

export async function saveGoal(id: string | null, goal: Omit<Resolution, 'id'>) {
  const unit = goal.type === HABIT ? 'days' : goal.unit;
  const saved = await put('resolutions', id, {
    name: title(goal.name),
    area: { type: 'select', select: { name: goal.area } },
    type: { type: 'select', select: { name: goal.type } },
    target: { type: 'number', number: goal.target },
    unit: words(unit),
    why: words(goal.why),
    start: onDay(goal.start),
    end: onDay(goal.end),
  });
  const existing = state.goals.find((r) => r.id === saved);
  if (existing) Object.assign(existing, goal, { unit });
  changed();
}

/** Moves a row to Notion's archive, or brings it back. */
export async function archive(source: string, id: string, isArchived: boolean) {
  try {
    const result = await NotionDataSource.fromKey(source).page(id).updateByKey({ isArchived });
    if (result.status === 'error') throw new SaveError(result.error);
  } catch (error) {
    throw error instanceof SaveError ? error : new SaveError({ code: 'update_page_failed', message: String(error) });
  }
}
export async function archiveGoal(id: string, isArchived: boolean) {
  await archive('resolutions', id, isArchived);
  if (!isArchived) return;
  state.goals = state.goals.filter((r) => r.id !== id);
  state.resolutions = state.resolutions.filter((r) => r.id !== id);
  changed();
}
export async function archiveTogether(id: string) {
  await archive('together', id, true);
  state.together = state.together.filter((t) => t.id !== id);
  changed();
}

let planSaved = false;
let planQueue: Promise<unknown> = Promise.resolve();
/** Saves answers one after the other, so the first save makes the row and the rest change it. */
export function savePlan(values: Partial<Omit<Plan, 'id'>>) {
  const run = planQueue.then(async () => {
    const properties: NotionPagePropertyWrites = { year: title(today().slice(0, 4)) };
    for (const key of PLAN_KEYS) if (values[key] !== undefined) properties[key] = words(values[key]);
    if (values.done !== undefined) properties.done = { type: 'checkbox', checkbox: values.done };
    const id = await put('plan', state.plan?.id ?? null, properties);
    planSaved = true;
    state.plan = { proud: '', leave: '', us: '', good: '', word: '', help: '', done: false, ...state.plan, ...values, id };
    changed();
  });
  planQueue = run.catch(() => {});
  return run;
}

/** Adds something to the shared list, or changes it on screen straight away and then saves it. */
export async function saveTogether(id: string | null, item: Omit<Together, 'id'>) {
  const existing = state.together.find((t) => t.id === id);
  const before = existing && { ...existing };
  if (existing) {
    Object.assign(existing, item, { id });
    changed();
  }
  try {
    const saved = await put('together', id, {
      name: title(item.name),
      month: { type: 'date', date: item.month ? { start: item.month } : null },
      done: { type: 'checkbox', checkbox: item.done },
    });
    if (!state.together.some((t) => t.id === saved)) state.together = [...state.together, { ...item, id: saved }];
  } catch (error) {
    if (existing) Object.assign(existing, before);
    throw error;
  } finally {
    changed();
  }
}

export async function saveReview(id: string | null, mon: string, review: Pick<Review, 'focus' | 'well' | 'blocked'>) {
  const saved = await put('reviews', id, {
    week: title(`Week of ${nice(mon)}`),
    date: onDay(mon),
    focus: words(review.focus),
    well: words(review.well),
    blocked: words(review.blocked),
  });
  state.reviews = [{ id: saved, date: mon, ...review }, ...state.reviews.filter((v) => v.id !== saved)];
  changed();
}
export const reviewOf = (mon: string) => state.reviews.find((v) => v.date >= mon && v.date <= add(mon, 6));

/** Shows the entry straight away, then saves it. Takes it back if the save fails. */
export async function logEntry(r: Resolution, amount: number | null, day: string): Promise<Entry> {
  const entry: Pending = { id: `new-${Math.random()}`, amount, day };
  const drop = () => added.set(r.id, (added.get(r.id) ?? []).filter((e) => e !== entry));
  added.set(r.id, [entry, ...(added.get(r.id) ?? [])]);
  begin(r.id);
  changed();
  try {
    const properties: NotionPagePropertyWrites = {
      entry: title(r.name),
      resolution: { type: 'relation', relation: [{ id: r.id }] },
      date: onDay(day),
    };
    if (amount !== null) properties.amount = { type: 'number', number: amount };
    const result = await createPage({ parent: logSource(), properties });
    if (result.status === 'error') throw new SaveError(result.error);
    entry.id = result.page.target.pageId;
    return entry;
  } catch (error) {
    drop();
    throw error instanceof SaveError ? error : new SaveError({ code: 'create_page_failed', message: String(error) });
  } finally {
    finish(r.id);
    changed();
  }
}

/** Unlinks the entry, so Notion's own formulas stop counting it, and archives it. */
export async function removeEntry(r: Resolution, entry: Entry) {
  removed.add(entry.id);
  changed();
  try {
    const result = await logSource()
      .page(entry.id)
      .updateByKey({ properties: { resolution: { type: 'relation', relation: [] } }, isArchived: true });
    if (result.status === 'error') throw new SaveError(result.error);
    added.set(r.id, (added.get(r.id) ?? []).filter((e) => e.id !== entry.id));
  } catch (error) {
    removed.delete(entry.id);
    throw error instanceof SaveError ? error : new SaveError({ code: 'update_page_failed', message: String(error) });
  } finally {
    changed();
  }
}
