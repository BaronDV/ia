/**
 * Asks the helper for what a block can't do: read the text of a note, change it, or ask the AI.
 * It can't answer directly, so the request and the answer both go through a row of the Helper list.
 */
import { NotionDataSource } from '@notionhq/custom-blocks/data-sources';
import type { DataSourceQueryItem } from '@notionhq/custom-blocks/data-sources';
import { NOTES_HELPER } from '../../../src/helper';
import type { Job } from '../../../src/brain';
import type { Sorry } from '../../../src/prompts';
import { idOf, put, text, title } from '../../today/src/data';
import { long, made, pick } from './data';

const address: string = NOTES_HELPER || import.meta.env.VITE_BRAIN_HELPER || '';
/** Without a helper, notes open in Notion instead. */
export const canHelp = address !== '';
/** Credits a month. Set the same limit on the agent in Notion, because that is the one that counts. */
export const LIMIT = 300;

type Row = { id: string; job: string; status: string; input: string; result: string; credits: number; made: string };
type Open = { resolve: (value: any) => void; reject: (error: Error) => void };
let rows: Row[] = [];
/** The rows that were there when the app opened. */
let before: Set<string> | undefined;
const waiting = new Map<string, Open>();

const WHY: Record<Sorry['code'], string> = {
  closed: "The app can't open this note. Open it in Notion, or check that the helper has access to your notes.",
  changed: 'This part was changed in Notion since you opened it, so nothing was saved. Close this to see the newest text, then try again.',
  twice: 'The same line is in this note twice, so the app can’t tell which one you mean. Change it in Notion.',
  refused: 'Notion didn’t accept that change, so nothing was saved. Try it in Notion.',
  empty: 'There isn’t enough text in there yet. Write a bit more first.',
  off: 'The AI isn’t connected yet.',
  paused: 'The AI reached its limit for this month, or is paused. Check the agent in Notion.',
  unclear: 'The AI gave an answer the app couldn’t use. Try again.',
  failed: 'That didn’t work. Try again in a moment.',
};
const LATE = 'This is taking too long. Try again in a moment.';
const OFFLINE = 'The app can’t reach Notion. Check your connection and try again.';

/* ---------- The list ---------- */
const number = (item: DataSourceQueryItem) => {
  const p = item.data.getPropertyByKey('credits');
  return (p?.type === 'number' && p.number) || 0;
};
export function watchHelper(changed: () => void) {
  NotionDataSource.fromKey('helper')
    .createQuery({ sorts: [{ key: 'created', direction: 'descending' }] })
    .subscribe({
      limit: 999,
      onSnapshot(snapshot) {
        // The rest of the app works without this list, so it only matters once someone asks for something.
        if (snapshot.status === 'error') console.warn(`${snapshot.error.code}: ${snapshot.error.message}`);
        if (snapshot.status !== 'success') return;
        rows = snapshot.items.map((item) => ({ id: idOf(item), job: text(item, 'job'), status: text(item, 'status'), input: text(item, 'input'), result: text(item, 'result'), credits: number(item), made: made(item) }));
        before ??= new Set(rows.map((r) => r.id));
        for (const row of rows) settle(row);
        changed();
      },
    });
}
function settle(row: Row) {
  const open = waiting.get(row.id);
  if (!open || !['Done', 'Failed'].includes(row.status)) return;
  waiting.delete(row.id);
  try {
    const result = JSON.parse(row.result);
    if (row.status === 'Done') open.resolve(result);
    else open.reject(new Error(WHY[result.sorry as Sorry['code']] ?? WHY.failed));
  } catch {
    open.reject(new Error(WHY.failed));
  }
  // The text was only passing through.
  void put('helper', row.id, { input: long(''), result: long('') }).catch((error) => console.warn(error));
}
/** What the AI used this month, as far as the rows say. */
export const creditsUsed = (now = new Date()) => {
  const month = (time: Date) => `${time.getFullYear()}-${time.getMonth()}`;
  return Math.round(rows.filter((r) => month(new Date(r.made)) === month(now)).reduce((sum, r) => sum + r.credits, 0));
};

/* ---------- Asking ---------- */
const poke = (id: string) => fetch(address, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ row: id }) });
const QUICK: Job[] = ['open', 'add', 'edit'];
/** Seconds after which to ask again, and the last one to give up. Asking again never does the same thing twice. */
const patience = (job: Job) => (QUICK.includes(job) ? [15, 35, 60] : [60, 120, 180, 240]);

/** Waits for the answer in this row. Counts seconds in which the app is open, not the ones it slept. */
function answer<T>(id: string, job: Job): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const again = patience(job);
    let seconds = 0;
    const clock = setInterval(() => {
      if (!waiting.has(id)) return clearInterval(clock);
      if (++seconds < again[0]!) return;
      again.shift();
      if (again.length) return void poke(id).catch(() => {});
      waiting.delete(id);
      // Closed, so a helper that wakes up late doesn't write something you have since done yourself.
      void put('helper', id, { status: pick('Failed') }).catch((error) => console.warn(error));
      reject(new Error(LATE));
    }, 1000);
    waiting.set(id, { resolve, reject });
    const row = rows.find((r) => r.id === id);
    if (row) settle(row);
  });
}
export async function ask<T>(job: Job, note = '', input: unknown = {}): Promise<T> {
  if (!canHelp) throw new Error('The helper isn’t connected yet, so this only works in Notion for now.');
  const id = await put('helper', null, { job: title(job), note: long(note), input: long(JSON.stringify(input)), status: pick('Waiting') });
  const reply = answer<T>(id, job);
  try {
    await poke(id);
  } catch (error) {
    console.warn(error);
    waiting.delete(id);
    void put('helper', id, { status: pick('Failed'), input: long('') }).catch(() => {});
    throw new Error(OFFLINE);
  }
  return reply;
}

/** A question from an earlier visit whose answer was never shown, because Notion closed the app. */
export function leftOver(): { question: string; reply: Promise<unknown> } | null {
  const day = Date.now() - 864e5;
  const row = rows.find((r) => before?.has(r.id) && r.job === 'ask' && r.input && ['Waiting', 'Working', 'Done'].includes(r.status) && !waiting.has(r.id) && Date.parse(r.made) > day);
  if (!canHelp || !row) return null;
  try {
    const { question } = JSON.parse(row.input);
    const reply = answer(row.id, 'ask');
    if (row.status !== 'Done') void poke(row.id).catch(() => {});
    before!.delete(row.id); // so it is only picked up once
    return { question: String(question), reply };
  } catch {
    return null;
  }
}
