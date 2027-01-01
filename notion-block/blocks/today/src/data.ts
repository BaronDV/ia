/** Live rows from the three connected databases, and the saves that go back to the Log. */
import { NotionDataSource } from '@notionhq/custom-blocks/data-sources';
import type { DataSourceQueryItem } from '@notionhq/custom-blocks/data-sources';
import { createPage } from '@notionhq/custom-blocks/pages';
import type { NotionPagePropertyWrites } from '@notionhq/custom-blocks/pages';
import { HABIT, isReady, type Entry, type Resolution } from './calc';
import { add, dayOf, nice } from './dates';

export type Review = { id: string; date: string; focus: string; well: string; blocked: string };
type Pending = Entry & { seenBy?: number };

export const state = {
  /** Filled in and ready to track. */
  resolutions: [] as Resolution[],
  /** Everything with a name, including those that still need a target or dates. */
  goals: [] as Resolution[],
  reviews: [] as Review[],
  reviewsLoaded: false,
  loaded: false,
  error: '',
  /** Resolutions with more entries than Notion will send. */
  partial: new Set<string>(),
};

const MAX_ROWS = 999;
const logSource = () => NotionDataSource.fromKey('log');

/* ---------- Reading ---------- */
const idOf = (item: DataSourceQueryItem) => item.page.target.pageId;
const plain = (items: { plainText?: string }[] | null) => (items ?? []).map((t) => t.plainText ?? '').join('');

function text(item: DataSourceQueryItem, key: string) {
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
function date(item: DataSourceQueryItem, key: string) {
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
function explain(failure: Failure) {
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
}

/* ---------- Saving ---------- */
const title = (value: string) => ({ type: 'title' as const, title: [{ plainText: value }] });
const words = (value: string) => ({ type: 'rich_text' as const, richText: value ? [{ plainText: value }] : [] });
const onDay = (value: string) => ({ type: 'date' as const, date: { start: value } });

/** Adds a row, or changes the one with this ID. Answers with the row's ID. */
async function put(source: string, id: string | null, properties: NotionPagePropertyWrites) {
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
