import type { AppState, Entry } from '../shared/types';

export type Op = { type: 'put'; entry: Entry } | { type: 'delete'; id: string };

/** What the server's data will look like once these changes arrive. */
export function applyOps(state: AppState, ops: Op[]): AppState {
  if (ops.length === 0) return state;
  const entries = new Map(state.entries.map((entry) => [entry.id, entry]));
  for (const op of ops) {
    if (op.type === 'put') entries.set(op.entry.id, op.entry);
    else entries.delete(op.id);
  }
  return { ...state, entries: [...entries.values()].sort((a, b) => a.date.localeCompare(b.date)) };
}
