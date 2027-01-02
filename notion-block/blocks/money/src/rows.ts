/** The three kinds of lists behind the expenses, live. The overview reads the same ones, two people at a time. */
import { NotionDataSource } from '@notionhq/custom-blocks/data-sources';
import type { DataSourceQueryItem } from '@notionhq/custom-blocks/data-sources';
import type { NotionPagePropertyWrites } from '@notionhq/custom-blocks/pages';
import { list } from '../../day/src/list';
import { archive, date, explain, idOf, onDay, text, title, words } from '../../today/src/data';
import { add, dayOf, today } from '../../today/src/dates';
import type { Kind, Line, Shared, Spent } from './sums';

/** What is still loading, and what went wrong. */
export const state = { waiting: new Set<string>(), wrong: new Map<string, string>() };
export const problem = () => [...state.wrong.values()][0] ?? '';

type Query = Parameters<NotionDataSource['createQuery']>[0];
export function table<T extends { id: string }>(source: string, read: (item: DataSourceQueryItem) => T, changed: () => void) {
  const all = list<T>(source, changed);
  const parts = new Map<string, T[]>();
  const stops = new Map<string, () => void>();
  const gone = new Set<string>();
  let adding: Promise<unknown> = Promise.resolve();
  /** Keeps one part of the list up to date. Asking for the same part again replaces it. */
  function follow(part: string, options?: Query) {
    const name = `${source} ${part}`;
    stops.get(part)?.();
    state.waiting.add(name);
    stops.set(
      part,
      NotionDataSource.fromKey(source)
        .createQuery(options)
        .subscribe({
          limit: 999,
          onSnapshot(snapshot) {
            if (snapshot.status === 'error') state.wrong.set(source, explain(snapshot.error));
            else if (snapshot.status === 'success') {
              state.wrong.delete(source);
              parts.set(part, snapshot.items.map(read));
              all.receive([...new Map([...parts.values()].flat().map((row) => [row.id, row])).values()]);
            } else return;
            state.waiting.delete(name);
            changed();
          },
        }),
    );
  }
  /** Something just added has no ID yet, so wait until it has. */
  const real = async (id: string) => {
    await adding.catch(() => {});
    return all.find(id)?.id ?? id;
  };
  async function away(id: string, on: boolean) {
    const row = await real(id);
    if (row.startsWith('new-')) return;
    if (on) gone.add(row);
    else gone.delete(row);
    changed();
    try {
      await archive(source, row, on);
    } catch (error) {
      if (on) gone.delete(row);
      else gone.add(row);
      changed();
      throw error;
    }
  }
  return {
    follow,
    rows: () => all.rows().filter((row) => !gone.has(row.id)),
    add(values: Omit<T, 'id'>, properties: NotionPagePropertyWrites) {
      const made = all.add(values, properties);
      adding = made;
      return made;
    },
    change: all.change,
    remove: (id: string) => away(id, true),
    putBack: (id: string) => away(id, false),
  };
}

/* ---------- Reading ---------- */
const centavos = (item: DataSourceQueryItem, key: string) => {
  const p = item.data.getPropertyByKey(key);
  return Math.round(((p?.type === 'number' && p.number) || 0) * 100);
};
export const ticked = (item: DataSourceQueryItem, key: string) => {
  const p = item.data.getPropertyByKey(key);
  return p?.type === 'checkbox' && p.checkbox === true;
};
export const made = (item: DataSourceQueryItem) => item.data.createdTime ?? new Date().toISOString();
/** A row someone typed in Notion may have no day. Then it counts on the day it was made. */
const dayIn = (item: DataSourceQueryItem) => date(item, 'day') || dayOf(made(item));

/** The newest two and a half months come first. Older cutoffs are asked for when someone looks at them. */
const RECENT = 75;
function byDay<T extends { id: string }>(rows: ReturnType<typeof table<T>>) {
  let edge = '';
  return {
    ...rows,
    watch() {
      edge = add(today(), -RECENT);
      rows.follow('recent', { filter: { key: 'day', date: { onOrAfter: edge } }, sorts: [{ key: 'day', direction: 'descending' }] });
      rows.follow('without a day', { filter: { key: 'day', date: { isEmpty: true } } });
    },
    look(from: string, to: string) {
      if (from < edge) rows.follow('earlier', { filter: { and: [{ key: 'day', date: { onOrAfter: from } }, { key: 'day', date: { onOrBefore: to } }] } });
    },
  };
}
export const spendingIn = (source: string, changed: () => void) =>
  byDay(table<Spent>(source, (item) => ({ id: idOf(item), name: text(item, 'name').trim(), amount: centavos(item, 'amount'), day: dayIn(item), category: text(item, 'category'), bill: text(item, 'bill').trim(), made: made(item) }), changed));
export const sharedIn = (source: string, changed: () => void) =>
  table<Shared>(source, (item) => ({ id: idOf(item), name: text(item, 'name').trim(), me: centavos(item, 'me'), other: centavos(item, 'other'), split: ticked(item, 'split'), settled: ticked(item, 'settled'), day: dayIn(item), category: text(item, 'category'), made: made(item) }), changed);
export const planIn = (source: string, changed: () => void) =>
  table<Line>(source, (item) => ({ id: idOf(item), name: text(item, 'name').trim(), kind: text(item, 'kind') as Kind, amount: centavos(item, 'amount'), cutoff: text(item, 'cutoff'), from: date(item, 'from'), until: date(item, 'until'), day: date(item, 'day'), made: made(item) }), changed);

/** What the columns are called in Notion: whose money is whose, and the categories. */
export function names(changed: () => void) {
  const found = { me: '', other: '' };
  NotionDataSource.fromKey('shared').subscribe((source) => {
    if (source.status === 'error' || source.type !== 'available') return;
    for (const key of ['me', 'other'] as const) found[key] = (source.getPropertyByKey(key)?.name ?? '').replace(/ paid$/i, '');
    changed();
  });
  return found;
}
export function options(source: string, key: string, otherwise: string[], changed: () => void) {
  const found = { names: otherwise };
  NotionDataSource.fromKey(source).subscribe((binding) => {
    if (binding.status === 'error' || binding.type !== 'available') return;
    const property = binding.getPropertyByKey(key);
    const all = property?.type === 'select' ? property.options.map((o) => o.name) : [];
    if (all.length) found.names = all;
    changed();
  });
  return found;
}

/* ---------- Writing ---------- */
const number = (amount: number) => ({ type: 'number' as const, number: amount / 100 });
const pick = (name: string) => ({ type: 'select' as const, select: name ? { name } : null });
const day = (value: string) => (value ? onDay(value) : { type: 'date' as const, date: null });
const tick = (checkbox: boolean) => ({ type: 'checkbox' as const, checkbox });
const WRITE: Record<string, (value: never) => NotionPagePropertyWrites[string]> = {
  name: title, kind: pick, amount: number, me: number, other: number, cutoff: pick, category: pick, from: day, until: day, day, bill: words, split: tick, settled: tick,
};
/** Only the columns in `values`, the way Notion wants them. */
export const writes = (values: object): NotionPagePropertyWrites => Object.fromEntries(Object.entries(values).filter(([key, value]) => key in WRITE && value !== undefined).map(([key, value]) => [key, WRITE[key]!(value as never)]));
