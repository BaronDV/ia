/** Write: one line, or a whole note. Nothing you type is lost before Notion has it. */
import { h } from '../../today/src/dom';
import { message, toast } from '../../today/src/ui';
import { quietly, render } from './app';
import { capture, courses, findNote, letGo, state } from './data';
import { editor } from './editor';
import { ask, canHelp } from './helper';
import { kept } from './kept';
import { toMarkdown, type Line } from './markdown';
import { NOW } from './rules';

type Draft = { title: string; lines: Line[]; course: string };
/** A note on its way. It gets its page first, and the text follows. */
type Sending = { title: string; text: string; course: string; note: string; /** Tried before, so the text may be there already. */ again?: boolean };

const BLANK: Draft = { title: '', lines: [], course: '' };
const draft: Draft = { ...BLANK, ...kept.get<Draft>('write') };
const unsent: Sending[] = kept.get<Sending[]>('unsent') ?? [];
const busy = new Set<Sending>();
const keepUnsent = () => kept.set('unsent', unsent.length ? unsent : null);
const written = () => !!draft.title.trim() || draft.lines.some((l) => l.text.trim());
/** What isn't in Notion yet. */
export const drafts = () => Number(written()) + unsent.filter((s) => !busy.has(s)).length;

/* ---------- The screen ---------- */
/** Stays in place while everything around it changes, so typing is never interrupted. */
const title = h('textarea', { id: 'learned', rows: 1, maxlength: 1500, placeholder: 'One thing, in your own words', 'aria-labelledby': 'ask-learned' });
title.value = draft.title;
const space = editor(draft.lines, 'The note', 'Add more, if you like', (lines) => {
  draft.lines = lines;
  keep();
});
const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Where it’s from' });
const status = h('div', { class: 'stack sending' });
export const saveButton = h('button', { type: 'button', class: 'strong', onclick: () => save() }, 'Save');
const page = h('div', { class: 'page writing' }, status, h('div', { class: 'capture' }, h('h1', { id: 'ask-learned' }, 'What did you learn?'), title, chips), canHelp && space.el);

function keep() {
  kept.set('write', written() ? draft : null);
  saveButton.disabled = !written();
}
title.addEventListener('input', () => {
  draft.title = title.value;
  keep();
});
title.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  e.preventDefault();
  if (canHelp) space.focus();
  else save();
});
export function writeScreen() {
  keep();
  const now = courses().filter((c) => c.status === NOW);
  chips.hidden = !now.length;
  const pick = (id: string) => {
    draft.course = draft.course === id ? '' : id;
    keep();
    render();
  };
  chips.replaceChildren(...now.map((c) => h('button', { type: 'button', 'aria-pressed': String(c.id === draft.course), 'aria-label': `From ${c.name}`, onclick: () => pick(c.id) }, c.name)));
  status.replaceChildren(
    ...unsent.map((s) =>
      h(
        'div',
        { class: 'end' },
        h('span', null, s.title),
        h('span', { class: 'soft', role: 'status' }, busy.has(s) ? 'Saving the text…' : s.note ? 'Its text isn’t in Notion yet. It’s safe here.' : 'This isn’t in Notion yet. It’s safe here.'),
        !busy.has(s) && h('div', { class: 'chips' }, h('button', { type: 'button', 'aria-label': `Try again: ${s.title}`, onclick: () => void send(s) }, 'Try again')),
      ),
    ),
  );
  status.hidden = !unsent.length;
  return page;
}

/* ---------- Saving ---------- */
function save() {
  if (!written()) return;
  const lines = [...draft.lines];
  let name = draft.title.trim().replace(/\s*\n\s*/g, ' ');
  // Without a title, the first line is one.
  if (!name) name = lines.splice(lines.findIndex((l) => l.text.trim()), 1)[0]!.text.trim();
  const sending: Sending = { title: name, text: toMarkdown(lines), course: draft.course, note: '' };
  // The course stays chosen, because one class gives more than one note.
  Object.assign(draft, { title: '', lines: [] });
  title.value = '';
  space.set([]);
  unsent.push(sending);
  void send(sending);
}
async function send(s: Sending) {
  if (busy.has(s)) return;
  busy.add(s);
  keepUnsent();
  render();
  try {
    const from = courses().find((c) => c.id === s.course);
    if (!s.note) {
      s.note = await capture(s.title, from);
      keepUnsent();
      const note = findNote(s.note);
      const undo = () => {
        unsent.splice(unsent.indexOf(s) >>> 0, 1);
        keepUnsent();
        if (note) quietly(letGo(note));
      };
      toast(from ? `Saved to ${from.name}` : 'Saved', 'Undo', undo);
    }
    if (s.text && unsent.includes(s)) {
      const input = { text: s.text, again: s.again };
      s.again = true;
      keepUnsent();
      await ask('add', s.note, input);
    }
    unsent.splice(unsent.indexOf(s) >>> 0, 1);
  } catch (error) {
    toast(message(error));
  } finally {
    busy.delete(s);
    keepUnsent();
    render();
  }
}
/** Goes on with what was on its way when Notion closed the app. */
export function sendAll() {
  const go = () => (state.ready.size < 3 ? setTimeout(go, 500) : unsent.forEach((s) => void send(s)));
  if (unsent.length) go();
}
