/** Rows from one database that change on screen straight away, and then in Notion. */
import type { NotionPagePropertyWrites } from '@notionhq/custom-blocks/pages';
import { put } from '../../today/src/data';

type Change<T> = { id: string; values: Partial<T>; saved?: boolean };

export function list<T extends { id: string }>(source: string, changed: () => void) {
  /** Rows as Notion last sent them. */
  let sent: T[] = [];
  /** Rows that arrived while a new one was being saved. They may already have it, under an ID not known yet. */
  let held: T[] | null = null;
  let saving = false;
  let added: T[] = [];
  let changes: Change<T>[] = [];
  /** Real IDs of rows first shown with a made-up one. */
  const ids = new Map<string, string>();
  const real = (id: string) => ids.get(id) ?? id;

  const receive = (rows: T[]) => {
    if (saving) return void (held = rows);
    sent = rows;
    const known = new Set(rows.map((r) => r.id));
    added = added.filter((r) => !known.has(r.id));
    changes = changes.filter((c) => !c.saved);
  };
  // One at a time, so a quick second tap never overtakes the first.
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <R>(run: () => Promise<R>) => {
    const turn = queue.then(run);
    queue = turn.catch(() => {});
    return turn;
  };
  const rows = () =>
    [...sent, ...added].map((r) => Object.assign({}, r, ...changes.filter((c) => real(c.id) === r.id).map((c) => c.values)) as T);

  return {
    rows,
    receive,
    find: (id: string) => rows().find((r) => r.id === real(id)),
    /** Shows a new row, then saves it and gives its ID. Takes it back if the save fails. */
    add(values: Omit<T, 'id'>, properties: NotionPagePropertyWrites) {
      const made = `new-${Math.random()}`;
      const row = { ...values, id: made } as T;
      added.push(row);
      changed();
      return inTurn(async () => {
        saving = true;
        try {
          row.id = await put(source, null, properties);
          ids.set(made, row.id);
          return row.id;
        } catch (error) {
          added = added.filter((r) => r !== row);
          throw error;
        } finally {
          saving = false;
          if (held) receive(held);
          held = null;
          changed();
        }
      });
    },
    /** Shows a change, then saves it. Takes it back if the save fails. */
    change(id: string, values: Partial<T>, properties: NotionPagePropertyWrites) {
      const change: Change<T> = { id, values };
      const drop = () => (changes = changes.filter((c) => c !== change));
      changes.push(change);
      changed();
      return inTurn(async () => {
        // The row itself didn't save, and that has already been said.
        if (real(id).startsWith('new-')) return void drop();
        try {
          await put(source, real(id), properties);
          change.saved = true;
        } catch (error) {
          drop();
          throw error;
        } finally {
          changed();
        }
      });
    },
  };
}
