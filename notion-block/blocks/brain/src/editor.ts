/** A small writing space: every line is its own box, so a heading looks like one and a list has its dots. */
import { h, icon } from '../../today/src/dom';
import type { Line } from './markdown';

const KINDS: [Line['kind'], string][] = [['text', 'Text'], ['head', 'Heading'], ['list', 'List'], ['todo', 'To-do']];
/** Typing one of these at the start of a line does the same as its button. */
const SIGNS: [RegExp, Line['kind']][] = [[/^#{1,3} /, 'head'], [/^(- )?\[[ xX]?\] /, 'todo'], [/^[-*•] (?!\[)/, 'list']];

export function editor(start: Line[], label: string, hint: string, changed: (lines: Line[]) => void = () => {}) {
  type Row = Line & { el: HTMLElement; box: HTMLTextAreaElement };
  let rows: Row[] = [];
  let at: Row | undefined;
  const space = h('div', { class: 'space', role: 'group', 'aria-label': label });
  const buttons = KINDS.map(([kind, name]) => h('button', { type: 'button', onclick: () => turn(kind) }, name));
  const tools = h('div', { class: 'tools', role: 'group', 'aria-label': 'What this line is' }, ...buttons);
  // Keeps the keyboard open while you tap a button.
  tools.addEventListener('mousedown', (e) => e.preventDefault());

  const lines = (): Line[] => rows.map(({ kind, text, done }) => ({ kind, text, ...(done && { done }) }));
  const tell = () => {
    follow();
    changed(lines());
  };
  function follow() {
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String((at ?? rows[0])?.kind === KINDS[i]![0])));
    rows.forEach((row, i) => {
      row.box.placeholder = rows.length === 1 && row.kind === 'text' ? hint : '';
      row.box.setAttribute('aria-label', `${label}, line ${i + 1}`);
    });
  }
  function dress(row: Row) {
    const tick = () => {
      row.done = !row.done;
      dress(row);
      tell();
    };
    row.el.className = `row-of ${row.kind}${row.done ? ' over' : ''}`;
    row.el.replaceChildren(
      ...(row.kind === 'todo' ? [h('button', { type: 'button', class: 'check', role: 'checkbox', 'aria-checked': String(!!row.done), 'aria-label': 'Done', onclick: tick }, h('i', null, row.done && icon('tick')))] : []),
      ...(row.kind === 'list' ? [h('span', { class: 'dot', 'aria-hidden': 'true' }, '•')] : []),
      row.box,
    );
  }
  const focus = (row: Row, caret = row.text.length) => {
    at = row;
    row.box.focus({ preventScroll: false });
    row.box.setSelectionRange(caret, caret);
  };
  function make(line: Line): Row {
    const box = h('textarea', { rows: 1, autocapitalize: 'sentences', maxlength: 4000 });
    box.value = line.text;
    const row: Row = { ...line, el: h('div'), box };
    box.addEventListener('focus', () => ((at = row), follow()));
    box.addEventListener('input', () => typed(row));
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !box.selectionStart && !box.selectionEnd) back(row, e);
      if (e.key === 'ArrowUp' && !box.selectionStart) step(row, -1, e);
      if (e.key === 'ArrowDown' && box.selectionStart === box.value.length) step(row, 1, e);
    });
    dress(row);
    return row;
  }
  const step = (row: Row, by: number, e: Event) => {
    const to = rows[rows.indexOf(row) + by];
    if (to) e.preventDefault(), focus(to, by < 0 ? to.text.length : 0);
  };
  function put(all: Row[]) {
    rows = all;
    // Only what moved, because taking a box off the page closes the keyboard.
    all.forEach((row, i) => space.children[i] !== row.el && space.insertBefore(row.el, space.children[i] ?? null));
    while (space.children.length > all.length) space.lastChild!.remove();
  }
  /** A new line makes a new box. That also works for text you paste. */
  function typed(row: Row) {
    const parts = row.box.value.replace(/\r/g, '').split('\n');
    const caret = row.box.selectionStart ?? 0;
    if (parts.length > 1 && !row.text && parts.every((p) => !p) && row.kind !== 'text') {
      // Enter on an empty item ends the list.
      row.box.value = '';
      row.kind = 'text';
      dress(row);
      focus(row);
      return tell();
    }
    row.box.value = row.text = parts[0]!;
    if (parts.length > 1) {
      const more = parts.slice(1).map((text) => make({ kind: row.kind === 'head' ? 'text' : row.kind, text }));
      const i = rows.indexOf(row);
      put([...rows.slice(0, i + 1), ...more, ...rows.slice(i + 1)]);
      const last = more.at(-1)!;
      for (const one of more) shape(one);
      // In the middle of a line, the rest moves down and you go on in front of it.
      focus(last, more.length === 1 && caret <= parts[0]!.length + 1 ? 0 : last.text.length);
    } else if (shape(row)) focus(row);
    tell();
  }
  function shape(row: Row) {
    const [sign, kind] = (row.kind === 'text' && SIGNS.find(([pattern]) => pattern.test(row.text))) || [];
    if (!sign) return false;
    row.done = /^(- )?\[[xX]\]/.test(row.text);
    row.box.value = row.text = row.text.replace(sign, '');
    row.kind = kind!;
    dress(row);
    return true;
  }
  /** At the start of a line: first it becomes plain text, then it joins the one above. */
  function back(row: Row, e: Event) {
    const above = rows[rows.indexOf(row) - 1];
    if (row.kind === 'text' && !above) return;
    e.preventDefault();
    if (row.kind !== 'text') {
      row.kind = 'text';
      row.done = false;
      dress(row);
      focus(row, 0);
    } else {
      const caret = above!.text.length;
      above!.box.value = above!.text += row.text;
      focus(above!, caret);
      put(rows.filter((r) => r !== row));
    }
    tell();
  }
  function turn(kind: Line['kind']) {
    const row = at && rows.includes(at) ? at : rows.at(-1)!;
    row.kind = row.kind === kind ? 'text' : kind;
    row.done = false;
    const caret = row.box.selectionStart ?? row.text.length;
    dress(row);
    focus(row, caret);
    tell();
  }
  const set = (all: Line[]) => {
    at = undefined;
    space.replaceChildren();
    put((all.length ? all : [{ kind: 'text' as const, text: '' }]).map(make));
    follow();
  };
  // Tapping the empty space below goes on with the last line.
  space.addEventListener('click', (e) => e.target === space && focus(rows.at(-1)!));
  set(start);
  return { el: h('div', { class: 'editor' }, tools, space), lines, set, focus: () => focus(rows[0]!) };
}
