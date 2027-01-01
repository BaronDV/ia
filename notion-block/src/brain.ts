/**
 * Opens, writes and asks for the Second Brain app. Runs in Notion, not in the block.
 *
 * A block can't read the text of a page, and a webhook can't answer one. So the block writes what it needs in a
 * row of the Helper list and sends only that row's ID here. The answer goes into the same row.
 */
import type { Client } from '@notionhq/client';
import { MOST, pieces } from './pieces.js';
import { PROMPTS, Sorry, readAnswer, readCards, readMarks, readPoints, type Given, type Reading } from './prompts.js';

export const JOBS = ['open', 'add', 'edit', 'ask', 'quiz', 'cards', 'tidy', 'mark'] as const;
export type Job = (typeof JOBS)[number];
/** The two lists this may touch, and the agent it may ask. */
export type Places = { helper?: string; notes?: string; agent?: string };
/** A note's text. `missing` says that some of it can't be shown here. */
export type Text = { text: string; missing: boolean };

type Api = Pick<Client, 'pages' | 'sessions' | 'dataSources'>;
type Wait = (ms: number) => Promise<unknown>;
type Page = Extract<Awaited<ReturnType<Client['pages']['retrieve']>>, { properties: unknown }>;
type Row = { id: string; job: string; note: string; input: any; status: string; session: string };
type Kit = { notion: Api; places: Places; row: Row; wait: Wait; /** Another try at something that may have been done already. */ again: boolean };

const UUID = /^[0-9a-f]{8}-?([0-9a-f]{4}-?){3}[0-9a-f]{12}$/i;
const same = (a?: string, b?: string) => !!a && !!b && a.replaceAll('-', '').toLowerCase() === b.replaceAll('-', '').toLowerCase();
const inside = (page: Page, list?: string) => page.parent.type === 'data_source_id' && same(page.parent.data_source_id, list) && !page.in_trash;

/** The row a request is about. Anything else in it is ignored. */
export function readRow(body: unknown) {
  const row = (body as { row?: unknown } | null)?.row;
  return typeof row === 'string' && UUID.test(row) ? row : null;
}

/* ---------- Rows and pages ---------- */
function text(page: Page, name: string) {
  const p = page.properties[name];
  const parts = p?.type === 'title' ? p.title : p?.type === 'rich_text' ? p.rich_text : [];
  return parts.map((t) => t.plain_text).join('');
}
const long = (value: string) => ({ type: 'rich_text' as const, rich_text: pieces(value).map((content) => ({ type: 'text' as const, text: { content } })) });
const code = (error: unknown) => (error as { code?: string }).code ?? '';
/** A row saved a moment ago can take a few seconds to open. */
async function opened(notion: Api, id: string, wait: Wait) {
  for (let tries = 0; ; tries++) {
    try {
      const page = await notion.pages.retrieve({ page_id: id });
      if (!('properties' in page)) throw new Sorry('closed');
      return page;
    } catch (error) {
      if (code(error) !== 'object_not_found' || tries === 3) throw error;
      await wait(1000);
    }
  }
}
function input(value: string) {
  try {
    return JSON.parse(value || '{}');
  } catch {
    throw new Sorry('failed');
  }
}
async function save(notion: Api, id: string, status: string, more: { result?: unknown; session?: string; credits?: number } = {}) {
  await notion.pages.update({
    page_id: id,
    properties: {
      Status: { type: 'select', select: { name: status } },
      ...(more.result !== undefined && { Result: long(JSON.stringify(more.result)) }),
      ...(more.session && { Session: long(more.session) }),
      ...(more.credits !== undefined && { Credits: { type: 'number', number: more.credits } }),
    },
  });
}

/* ---------- The text of a note ---------- */
const V2 = { markdown_version: 'v2' } as const;
type Markdown = Awaited<ReturnType<Client['pages']['retrieveMarkdown']>>;
function shown({ markdown, truncated, unknown_block_ids }: Markdown): Text {
  let at = markdown.length;
  // Quotes and line breaks take more room in the row than on the page.
  while (JSON.stringify(markdown.slice(0, at)).length > MOST - 100) at = Math.floor(at * 0.9);
  return { text: markdown.slice(0, at), missing: truncated || unknown_block_ids.length > 0 || at < markdown.length };
}
/** Opens a note, and only a note: the row can't point anywhere else. */
async function read({ notion, places, wait }: Kit, id: string) {
  if (!UUID.test(id)) throw new Sorry('closed');
  const get = () => notion.pages.retrieveMarkdown({ page_id: id, ...V2 });
  // Both at once, because someone is waiting. A note made a moment ago may need the second try.
  const early = get().catch(() => null);
  const page = await opened(notion, id, wait);
  if (!inside(page, places.notes)) throw new Sorry('closed');
  return { page, body: (await early) ?? (await get()) };
}
/** Only the letters, because Notion may space the same text differently. */
const letters = (value: string) => value.replace(/[\s\\]+/g, '');

/** Where this text stands by itself, as whole lines. */
export function whole(all: string, part: string) {
  const found: number[] = [];
  for (let at = all.indexOf(part); part && at >= 0; at = all.indexOf(part, at + 1)) {
    const before = all.slice(all.lastIndexOf('\n', at - 1) + 1, at);
    const after = all[at + part.length];
    if (!before.trim() && (after === undefined || after === '\n')) found.push(at);
  }
  return found;
}
/** The change to ask for. It takes in a neighbouring line when the same words are also part of another one. */
export function change(all: string, old: string, now: string) {
  const places = whole(all, old);
  if (!places.length) throw new Sorry('changed');
  if (places.length > 1) throw new Sorry('twice');
  let from = places[0]!;
  let to = from + old.length;
  const once = () => all.indexOf(all.slice(from, to)) === all.lastIndexOf(all.slice(from, to));
  while (!once()) {
    if (to < all.length) to = all.indexOf('\n', to + 1) < 0 ? all.length : all.indexOf('\n', to + 1);
    else from = from < 2 ? 0 : all.lastIndexOf('\n', from - 2) + 1;
  }
  return { old_str: all.slice(from, to), new_str: all.slice(from, places[0]) + now + all.slice(places[0]! + old.length, to) };
}

async function add(kit: Kit): Promise<Text> {
  const { notion, row } = kit;
  const { text: content, top } = row.input;
  if (typeof content !== 'string' || !content.trim()) throw new Sorry('failed');
  const { body } = await read(kit, row.note);
  if (kit.again || row.input.again === true) {
    const [all, mine] = [letters(body.markdown), letters(content)];
    if (top ? all.startsWith(mine) : all.endsWith(mine)) return shown(body);
  }
  return shown(await notion.pages.updateMarkdown({ page_id: row.note, ...V2, type: 'insert_content', insert_content: { content, position: { type: top ? 'start' : 'end' } } }));
}
async function edit(kit: Kit): Promise<Text> {
  const { notion, row } = kit;
  const { old, now } = row.input;
  if (typeof old !== 'string' || typeof now !== 'string' || !old.trim() || !now.trim()) throw new Sorry('failed');
  const { body } = await read(kit, row.note);
  if (kit.again && !whole(body.markdown, old).length && whole(body.markdown, now).length) return shown(body);
  return shown(await notion.pages.updateMarkdown({ page_id: row.note, ...V2, type: 'update_content', update_content: { content_updates: [change(body.markdown, old, now)] } }));
}

/* ---------- The AI ---------- */
type Thought = { reply: string; credits?: number };
const LOOK = 1500;
const LOOKS = 30;
/**
 * Asks the agent, and waits. The session is written down first, so when this takes too long or stops halfway,
 * the next run picks up the same answer and nothing is paid twice. Gives null when it isn't ready yet.
 */
async function think({ notion, places, row, wait }: Kit, message: () => Promise<string> | string): Promise<Thought | null> {
  let id = row.session;
  if (!id) {
    if (!places.agent) throw new Sorry('off');
    try {
      id = (await notion.sessions.update({ agent_id: places.agent, message: await message() })).id;
    } catch (error) {
      if (['object_not_found', 'restricted_resource', 'unauthorized'].includes(code(error))) throw new Sorry('off');
      if (['validation_error', 'conflict_error'].includes(code(error))) throw new Sorry('paused');
      throw error;
    }
    await save(notion, row.id, 'Working', { session: id });
  }
  for (let looks = 0; looks < LOOKS; looks++) {
    const { status, credits_used, error } = await notion.sessions.retrieve({ session_id: id });
    if (status === 'completed') {
      const { results } = await notion.sessions.queryEvents({ session_id: id, filter: { property: 'type', event_type: { equals: 'agent.message' } }, sorts: [{ property: 'sequence', direction: 'descending' }], page_size: 1 });
      const last = results[0];
      const reply = last?.type === 'agent.message' ? last.content.map((part) => (part.type === 'text' ? part.text : '')).join('') : '';
      return { reply, credits: credits_used ?? undefined };
    }
    if (status === 'requires_action') {
      // It may only read, so there is nothing to approve.
      await notion.sessions.cancel({ session_id: id });
      throw new Sorry('failed');
    }
    if (!['queued', 'in_progress'].includes(status)) {
      console.warn(`The agent stopped: ${status} ${error?.code ?? ''}`);
      throw new Sorry(/limit|credit|paused/.test(error?.code ?? '') ? 'paused' : 'failed');
    }
    await wait(LOOK);
  }
  return null;
}
/** The notes a quiz or a card is about, with their text. */
async function readings(kit: Kit): Promise<Reading[]> {
  const ids: unknown[] = Array.isArray(kit.row.input.notes) ? kit.row.input.notes.slice(0, 8) : [kit.row.note];
  const all = await Promise.all(ids.map((id) => read(kit, String(id))));
  const found = all.map(({ page, body }) => {
    const title = Object.values(page.properties).find((p) => p.type === 'title');
    return { name: title?.title.map((t) => t.plain_text).join('') ?? '', words: text(page, 'In my words'), text: body.markdown };
  });
  if (!found.some((n) => letters(n.words + n.text).length > 40)) throw new Sorry('empty');
  return found;
}

const ABOUT = ['quiz', 'cards', 'tidy'] as const;
/** What goes into the row, or null when the AI needs more time. */
async function run(kit: Kit): Promise<{ result: unknown; credits?: number } | null> {
  const { row } = kit;
  const job = JOBS.find((j) => j === row.job);
  if (job === 'open') return { result: shown((await read(kit, row.note)).body) };
  if (job === 'add') return { result: await add(kit) };
  if (job === 'edit') return { result: await edit(kit) };
  if (!job) throw new Sorry('failed');
  const given: Given[] = job === 'mark' && Array.isArray(row.input.given) ? row.input.given.slice(0, 5) : [];
  const question = String(row.input.question ?? '').trim();
  if ((job === 'mark' && !given.length) || (job === 'ask' && !question)) throw new Sorry('failed');
  const about = ABOUT.find((j) => j === job);
  const thought = await think(kit, async () => (about ? PROMPTS[about](await readings(kit)) : job === 'mark' ? PROMPTS.mark(given) : PROMPTS.ask(question)));
  if (!thought) return null;
  const { reply, credits } = thought;
  try {
    return { credits, result: job === 'ask' ? readAnswer(reply) : job === 'mark' ? readMarks(reply, given.length) : job === 'tidy' ? readPoints(reply) : readCards(reply) };
  } catch (error) {
    // It was paid for, so it still counts towards the month.
    if (credits !== undefined) await save(kit.notion, row.id, 'Working', { credits });
    throw error;
  }
}

/** The app empties a row once it has shown the answer. This gets the ones it never came back for. */
async function sweep({ notion, places }: Kit) {
  const before = new Date(Date.now() - 864e5).toISOString();
  const full = (property: string) => ({ and: [{ property, rich_text: { is_not_empty: true as const } }, { timestamp: 'created_time' as const, created_time: { before } }] });
  const { results } = await notion.dataSources.query({ data_source_id: places.helper!, filter: { or: [full('Result'), full('Input')] }, page_size: 10 });
  for (const old of results) await notion.pages.update({ page_id: old.id, properties: { Input: long(''), Result: long('') } });
}

/** Does what one row of the Helper list asks for. */
export async function help(notion: Api, id: string, places: Places, wait: Wait = (ms) => new Promise((done) => setTimeout(done, ms))) {
  const page = await opened(notion, id, wait);
  if (!inside(page, places.helper)) return void console.warn('Ignored a request about a page outside the Helper list');
  const status = page.properties.Status?.type === 'select' ? (page.properties.Status.select?.name ?? '') : '';
  // Done already, or the app gave up on it.
  if (!['Waiting', 'Working'].includes(status)) return;
  const row: Row = { id, job: text(page, 'Job'), note: text(page, 'Note'), input: {}, status, session: text(page, 'Session') };
  const kit: Kit = { notion, places, row, wait, again: status === 'Working' };
  try {
    row.input = input(text(page, 'Input'));
    if (['add', 'edit'].includes(row.job) && !kit.again) await save(notion, id, 'Working');
    const done = await run(kit);
    if (!done) return;
    await save(notion, id, 'Done', done);
  } catch (error) {
    const sorry = error instanceof Sorry ? error.code : ['object_not_found', 'restricted_resource'].includes(code(error)) ? 'closed' : code(error) === 'validation_error' ? 'refused' : null;
    // Notion runs this again by itself for anything else, like a busy moment.
    if (!sorry) throw error;
    await save(notion, id, 'Failed', { result: { sorry } });
  }
  await sweep(kit).catch((error) => console.warn('Could not empty old rows', error));
}
