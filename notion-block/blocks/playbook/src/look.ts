/** Look up: one field for everything in the playbook, and the word list under it. */
import { h } from '../../today/src/dom';
import { goTo } from './app';
import { book, find, simple, type Found } from './book';
import { open } from './lesson';
import { inline } from './rich';

const MOST = 30;
const input = h('input', { type: 'search', placeholder: 'A word, an idea or a bit of code', 'aria-label': 'Look up', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' });
const count = h('p', { class: 'small soft', role: 'status' });
const results = h('div');
/** The words, with a letter above the first one of each. */
const words = () => {
  let letter = '';
  const list = book.words.flatMap((w) => {
    const first = w.name[0]!.toUpperCase();
    const entry = h('details', null, h('summary', null, w.name), h('p', null, ...inline(w.text)));
    if (first === letter) return [entry];
    return [h('h3', null, (letter = first)), entry];
  });
  return h('section', { class: 'block' }, h('h2', null, 'Words'), h('div', { class: 'words' }, list));
};

/** The part of the text where the word is. */
function around(f: Found, query: string) {
  if (f.kind === 'word') return f.text;
  const at = simple(f.text).indexOf(simple(query).trim().split(/\s+/)[0]!);
  const from = at > 60 ? f.text.indexOf(' ', at - 50) + 1 : 0;
  const text = f.text.slice(from, from + 130).replace(/\s+/g, ' ').trim();
  return text && `${from ? '…' : ''}${text}${from + 130 < f.text.length ? '…' : ''}`;
}
function go(f: Found) {
  if (f.page) goTo({ show: 'page', id: f.page });
  else open(f.module!, f.key!);
}
function look() {
  const query = input.value.trim();
  const found = find(query);
  count.textContent = !query ? '' : found.length ? `${found.length > MOST ? `First ${MOST} of ${found.length}` : found.length} found` : 'Nothing found. Try a shorter word.';
  results.replaceChildren(
    query
      ? h(
          'ul',
          null,
          found.slice(0, MOST).map((f) => {
            const inside = [h('small', { class: 'soft' }, f.where), h('span', null, f.name), around(f, query) && h('small', { class: 'soft' }, around(f, query))];
            return h('li', null, f.kind === 'word' ? h('div', { class: 'name' }, ...inside) : h('button', { type: 'button', class: 'name', onclick: () => go(f) }, ...inside));
          }),
        )
      : words(),
  );
}
input.addEventListener('input', look);
const page = h('div', { class: 'page find' }, h('h1', { tabindex: '-1' }, 'Look up'), h('div', null, input, count), results);
export function lookScreen() {
  if (!results.childElementCount) look();
  return page;
}
