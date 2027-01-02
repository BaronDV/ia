/** What two people wrote when they each planned the year, side by side. It only reads. */
import { NotionDataSource } from '@notionhq/custom-blocks/data-sources';
import type { DataSourceQueryItem } from '@notionhq/custom-blocks/data-sources';
import { explain, text, type PlanKey } from '../../today/src/data';
import { today } from '../../today/src/dates';

export const WHO = ['first', 'second'] as const;
export type Who = (typeof WHO)[number];
export const year = () => Number(today().slice(0, 4));
/** The same questions as blocks/today/src/plan.ts, which a test checks. */
export const questions = (y = year()): [key: PlanKey, ask: string][] => [
  ['proud', `What are you proud of from ${y - 1}?`],
  ['leave', `What do you want to leave behind in ${y - 1}?`],
  ['us', `What was your favourite moment together in ${y - 1}?`],
  ['good', `It’s December 31, ${y}. What made it a good year?`],
  ['word', `One word for your ${y}?`],
  ['help', 'How can the other one help you keep going?'],
];

type Side = { answers: Partial<Record<PlanKey, string>>; done: boolean; goals: { name: string; why: string }[] };
const nobody = (): Side => ({ answers: {}, done: false, goals: [] });
export const state = { first: nobody(), second: nobody(), together: [] as string[], ready: false, error: '' };
export const answered = (who: Who) => Object.values(state[who].answers).filter(Boolean).length;

const ticked = (row: DataSourceQueryItem, key: string) => {
  const p = row.data.getPropertyByKey(key);
  return p?.type === 'checkbox' && p.checkbox === true;
};
const oldestFirst = (a: DataSourceQueryItem, b: DataSourceQueryItem) => (a.data.createdTime ?? '').localeCompare(b.data.createdTime ?? '');

/** Everything here stays live, so the cover fills in while they're still answering. */
export function watch(changed: () => void) {
  const coming = new Set<string>();
  const wrong = new Map<string, string>();
  const rows = (key: string, use: (rows: DataSourceQueryItem[]) => void) => {
    coming.add(key);
    NotionDataSource.fromKey(key)
      .createQuery()
      .subscribe({
        limit: 100,
        onSnapshot(snapshot) {
          if (snapshot.status === 'error') wrong.set(key, explain(snapshot.error));
          else if (snapshot.status === 'success') {
            wrong.delete(key);
            use([...snapshot.items].sort(oldestFirst));
          } else return;
          coming.delete(key);
          state.ready = !coming.size;
          state.error = [...wrong.values()][0] ?? '';
          changed();
        },
      });
  };
  for (const who of WHO) {
    rows(`${who}_plan`, (all) => {
      const row = all.find((one) => text(one, 'year') === String(year()));
      state[who].done = !!row && ticked(row, 'done');
      state[who].answers = row ? Object.fromEntries(questions().map(([key]) => [key, text(row, key).trim()])) : {};
    });
    rows(`${who}_goals`, (all) => (state[who].goals = all.map((row) => ({ name: text(row, 'name'), why: text(row, 'why') })).filter((goal) => goal.name)));
  }
  rows('together', (all) => (state.together = all.map((row) => text(row, 'name')).filter(Boolean)));
}
