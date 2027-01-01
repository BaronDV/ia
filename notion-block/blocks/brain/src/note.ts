/** One note: what it says, what you can change, and what the AI can do with it. */
import { h, icon } from '../../today/src/dom';
import { close, message, openSheet, toast } from '../../today/src/ui';
import type { Text } from '../../../src/brain';
import { back, quietly, readNote, render } from './app';
import { findNote, letGo, notes, putBack, state } from './data';
import { editor } from './editor';
import { ask, canHelp } from './helper';
import { kept } from './kept';
import { changed, parse, ticked, toChange, toMarkdown, type Block, type Line } from './markdown';
import { draw } from './read';
import { CONCEPT, GONE, LOG, type Note } from './rules';
import { changeCard, changeSort, comesBack, from, open, startExplain } from './steps';
import { startCards, startQuiz, startSummary } from './study';

type Open = { blocks?: Block[]; missing?: boolean; problem?: string; busy?: boolean };
/** Texts opened during this visit. They show at once the next time, while the newest is fetched. */
const texts = new Map<string, Open>();
const textOf = (id: string) => texts.get(id) ?? texts.set(id, {}).get(id)!;
const take = (id: string, { text, missing }: Text) => Object.assign(textOf(id), { blocks: parse(text), missing, problem: undefined });

async function load(id: string) {
  const text = textOf(id);
  if (text.busy || !canHelp || id.startsWith('new-')) return;
  text.busy = true;
  const was = changes;
  try {
    const found = await ask<Text>('open', id);
    // Something changed since this was asked for, so this is the older text.
    if (was === changes) take(id, found);
  } catch (error) {
    text.problem = message(error);
  } finally {
    text.busy = false;
    render();
  }
}

/* ---------- Changing it ---------- */
let saving = 0;
/** Goes up with every change, so an older text never replaces a newer one. */
let changes = 0;
let queue: Promise<unknown> = Promise.resolve();
/** One after the other. Only the last answer is shown, because the ones before it are old by then. */
export function write(id: string, job: 'add' | 'edit', input: unknown): Promise<void> {
  saving++;
  changes++;
  const turn = queue.then(async () => {
    try {
      const text = await ask<Text>(job, id, input);
      if (saving === 1) take(id, text);
    } finally {
      saving--;
      changes++;
      render();
    }
  });
  queue = turn.catch(() => {});
  return turn;
}
/** A sheet whose button says what is going on. */
function saveSheet(name: string, run: () => Promise<void>, ...content: Parameters<typeof h>[2][]) {
  const act = openSheet(name, { label: 'Save', run: async () => {
    act!.textContent = 'Saving…';
    try {
      await run();
      close();
      toast('Saved');
    } finally {
      act!.textContent = 'Save';
    }
  } }, ...content);
}
function changeLine(id: string, block: Block) {
  const { simple, text } = toChange(block);
  const box = h('textarea', { rows: 3, maxlength: 8000, 'aria-label': 'This part' });
  box.value = text;
  const run = async () => {
    if (!box.value.trim()) throw new Error('To take this part out, open the note in Notion.');
    const now = changed(block, box.value, simple);
    if (now === block.raw) return;
    await write(id, 'edit', { old: block.raw, now }).catch((error) => {
      void load(id);
      throw error;
    });
  };
  saveSheet('Change this part', run, box, !simple && h('p', { class: 'soft' }, 'The signs around some words make them bold, or a link. Leave them where they are.'));
  box.focus({ preventScroll: true });
}
function tick(id: string, block: Block) {
  const now = ticked(block);
  const was = { done: block.done, raw: block.raw, sign: block.sign };
  const input = { old: block.raw, now };
  Object.assign(block, { done: !block.done, raw: now, sign: now.slice(0, block.sign.length) });
  render();
  quietly(
    write(id, 'edit', input).catch((error) => {
      Object.assign(block, was);
      render();
      throw error;
    }),
  );
}
function addMore(id: string) {
  const key = `add:${id}`;
  const space = editor(kept.get<Line[]>(key) ?? [], 'More', 'What do you want to add?', (lines) => kept.set(key, lines.some((l) => l.text) ? lines : null));
  const run = async () => {
    const text = toMarkdown(space.lines());
    if (!text) throw new Error('Write something first.');
    await write(id, 'add', { text });
    kept.set(key, null);
  };
  saveSheet('Add to the end', run, space.el);
  space.focus();
}

/* ---------- The screen ---------- */
export const reviewDots = (n: Note) => h('i', { class: `ring r${n.reviews.filter(Boolean).length}` });
const head = h('div', { class: 'top' });
const body = h('div', { class: 'text' });
const foot = h('div', { class: 'stack' });
const page = h('article', { class: 'page note' }, head, body, foot);
let shown = '';
const act = (label: string, run: () => void) => h('button', { type: 'button', onclick: run }, label);

function text(n: Note): (HTMLElement | false | undefined)[] {
  const it = textOf(n.id);
  if (!canHelp) return [h('p', { class: 'soft' }, 'Reading isn’t connected yet. Open this note in Notion to see its text.')];
  const again = h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => ((it.problem = undefined), void load(n.id), render()) }, 'Try again'));
  if (!it.blocks) return it.problem ? [h('p', { class: 'bad', role: 'alert' }, it.problem), again] : [h('p', { class: 'hide', role: 'status' }, 'Opening the text…'), h('div', { class: 'wait', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'))];
  const known = (id: string) => findNote(id)?.name;
  const drawn = draw(it.blocks, { name: known, go: readNote, change: (block) => changeLine(n.id, block), tick: (block) => tick(n.id, block) });
  return [
    it.problem ? h('p', { class: 'bad', role: 'alert' }, 'This may not be the newest text. ', it.problem) : undefined,
    ...(drawn.length ? drawn : [h('p', { class: 'soft' }, 'No text yet.')]),
    it.missing && h('p', { class: 'soft other' }, 'Some of this note can’t be shown here. Open it in Notion to see all of it.'),
  ];
}
/** The note, or nothing when it is gone. */
export function noteScreen(id: string): HTMLElement | null {
  const n = findNote(id);
  if (!n || n.status === GONE) return null;
  // Each time it opens, it gets the newest text. What it had last time shows meanwhile.
  if (shown !== n.id || !page.isConnected) {
    shown = n.id;
    void load(n.id);
  }
  const card = n.type === CONCEPT;
  const names = state.topics.filter((t) => n.topics.includes(t.id)).map((t) => t.name);
  head.replaceChildren(
    ...[
      h('h1', { class: n.name.length > 40 && 'long' }, n.name || 'No title'),
      h('p', { class: 'soft' }, h('span', null, [n.type || 'Not sorted yet', ...names].join(', ')), h('br'), from(n)),
      n.words && h('p', { class: 'answer pre' }, n.words),
      card && h('p', { class: 'soft back' }, reviewDots(n), comesBack(n)),
      n.questions && h('section', null, h('h2', { class: 'small soft' }, 'Open questions'), h('p', { class: 'why pre' }, n.questions)),
    ].filter((el): el is HTMLElement => !!el),
  );
  const parts = text(n).filter((el): el is HTMLElement => !!el);
  // Left alone while nothing changed, so a toggle stays open and a selection stays selected.
  const same = parts.map((el) => el.outerHTML).join('');
  if (body.dataset.for !== `${n.id}${same}`) {
    body.dataset.for = `${n.id}${same}`;
    body.replaceChildren(...parts);
  }
  const ready = !!textOf(n.id).blocks;
  const gone = () => {
    quietly(letGo(n));
    back();
    toast('Archived', 'Undo', () => quietly(putBack(n)));
  };
  foot.replaceChildren(
    ...[
      ready && h('div', { class: 'block' }, h('button', { type: 'button', class: 'invite', onclick: () => addMore(n.id) }, 'Add to the end'), h('p', { class: 'small soft' }, 'Or tap any line above to change it.')),
      canHelp && n.type !== LOG && h('section', { class: 'block' }, h('h2', null, 'With AI'), h('div', { class: 'chips' }, act('Quiz me', () => startQuiz([n])), !card && act('Suggest review cards', () => startCards(n)), act('Write a summary', () => startSummary(n)))),
      h(
        'section',
        { class: 'block' },
        h('h2', null, 'This note'),
        h(
          'div',
          { class: 'chips' },
          act('Open in Notion', () => open(n)),
          card && act(n.words ? 'Change the card' : 'Write the answer', () => changeCard(n)),
          !card && n.type !== LOG && act('Explain it', () => startExplain(n)),
          n.type !== LOG && act('Change type or topic', () => changeSort(n)),
          act('Archive', gone),
        ),
      ),
    ].filter((el): el is HTMLElement => !!el),
  );
  return page;
}
/** A row that opens a note. */
export const noteRow = (n: Note, small: string) => h('li', null, h('button', { type: 'button', class: 'name', onclick: () => readNote(n.id) }, n.name, h('small', { class: 'soft' }, small), icon('next')));
export const named = (ids: string[]) => ids.map((id) => notes().find((n) => n.id === id)).filter((n): n is Note => !!n);
