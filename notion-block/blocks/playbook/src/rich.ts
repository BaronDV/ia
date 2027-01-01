/** Draws the words of the playbook. They always go in as words, never as markup. */
import { h } from '../../today/src/dom';
import { byId, message, openSheet, toast } from '../../today/src/ui';
import { goTo } from './app';
import { fileOf, moduleOf, pageOf, type Link, type Piece, type Sample, type Text } from './book';
import { openLink } from './data';
import { picture } from './picture';

type Kid = Node | string;

/* ---------- Links ---------- */
async function copy(text: string, said: string, from?: HTMLElement) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Some phones don't allow that inside Notion, so select it, ready to copy by hand.
    if (!from) return;
    getSelection()?.selectAllChildren(from);
    if (!document.execCommand('copy')) return toast('Selected. Tap Copy.');
  }
  toast(said);
}
function showAddress(url: string) {
  const address = h('textarea', { readonly: true, rows: 3, 'aria-label': 'Address' });
  address.value = url;
  openSheet('Open this in your browser', { label: 'Copy', run: () => copy(url, 'Copied', address) }, h('p', { class: 'soft' }, 'Notion won’t open this site from here. Copy the address instead.'), address);
}
export function follow(url: string) {
  if (!url.startsWith('#')) return void openLink(url).then((fine) => fine || showAddress(url), (error) => toast(message(error)));
  const id = url.slice(1);
  if (moduleOf(id)) goTo({ show: 'module', id });
  else if (pageOf(id)) goTo({ show: 'page', id });
}

export function inline(text: Text): Kid[] {
  if (typeof text === 'string') return [text];
  return text.map((bit): Kid => {
    if (typeof bit === 'string') return bit;
    const [what, words, url] = bit;
    if (what === 'a') return h('button', { type: 'button', class: 'link', onclick: () => follow(url!) }, ...inline(words));
    return h(what, null, ...inline(words));
  });
}
export const links = (all: Link[]) =>
  h(
    'ul',
    { class: 'links' },
    all.map((l) => {
      const words = [h('span', null, l.name), l.note && h('small', { class: 'soft' }, l.note)];
      return h('li', null, l.url ? h('button', { type: 'button', class: 'name', onclick: () => follow(l.url) }, ...words) : h('span', { class: 'name' }, ...words));
    }),
  );

/* ---------- Code ---------- */
const COMMENT: Record<string, string> = { python: '#', bash: '#', yaml: '#', sql: '--', js: '//', css: '/*' };
/** Comments fade and texts are green. Enough to find your way, without a library for it. */
function colour({ lang, text }: Sample): Kid[] {
  const comment = COMMENT[lang]?.replace(/[/*]/g, '\\$&');
  if (!comment) return [text];
  const parts = new RegExp(`("""[\\s\\S]*?"""|"[^"\\n]*"|'[^'\\n]*')|((?:^|(?<=\\s))${comment}.*)`, 'gm');
  const out: Kid[] = [];
  let at = 0;
  for (const found of text.matchAll(parts)) {
    out.push(text.slice(at, found.index), h('span', { class: found[1] ? 'says' : 'aside' }, found[0]));
    at = found.index + found[0].length;
  }
  return [...out, text.slice(at)].filter((kid) => kid !== '');
}
export function code(sample: Sample) {
  const body = h('code', null, ...colour(sample));
  return h(
    'figure',
    { class: 'code' },
    h('figcaption', null, h('span', null, fileOf(sample)), h('button', { type: 'button', 'aria-label': `Copy ${fileOf(sample)}`, onclick: () => void copy(sample.text, 'Copied', body) }, 'Copy')),
    h('pre', { tabindex: '0', role: 'region', 'aria-label': fileOf(sample) }, body),
    sample.out !== undefined && h('div', { class: 'out' }, h('p', null, 'Prints'), h('pre', { tabindex: '0', role: 'region', 'aria-label': `What ${fileOf(sample)} prints` }, sample.out)),
    sample.ran === false && h('p', { class: 'unrun' }, 'Not run by me, only checked against the official docs.'),
  );
}

/* ---------- Pages ---------- */
/** An iPad or a computer, with room for a table. */
export const wide = window.matchMedia('(min-width: 720px)');
type Checks = (all: Extract<Piece, ['checks', unknown]>[1]) => HTMLElement;
/** `checks` draws the ticks, because those are saved. Only the pages of the plan have them. */
export function draw(pieces: Piece[], checks: Checks = () => h('div')): HTMLElement[] {
  return pieces.map((piece) => {
    if (piece[0] === 'h') return h('h2', null, ...inline(piece[1]));
    if (piece[0] === 'p') return h('p', null, ...inline(piece[1]));
    if (piece[0] === 'note') return h('div', { class: 'callout' }, h('p', null, ...inline(piece[1])));
    if (piece[0] === 'links') return links(piece[1]);
    if (piece[0] === 'code') return code(piece[1]);
    if (piece[0] === 'picture') return picture(piece[1]);
    if (piece[0] === 'checks') return checks(piece[1]);
    if (piece[0] === 'table') {
      const [, head, rows] = piece;
      if (wide.matches) return h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': head.join(', ') }, h('table', null, h('thead', null, h('tr', null, head.map((cell) => h('th', { scope: 'col' }, cell)))), h('tbody', null, rows.map((row) => h('tr', null, row.map((cell) => h('td', null, ...inline(cell))))))));
      // A table is hard to read on a phone, so each row becomes a small card.
      return h('ul', { class: 'cards' }, rows.map(([first, ...rest]) => h('li', null, h('h3', null, ...inline(first!)), h('dl', null, rest.map((cell, i) => cell !== '' && h('div', null, h('dt', null, head[i + 1]), h('dd', null, ...inline(cell))))))));
    }
    const numbered = piece[0] === 'ol';
    return h('ul', { class: 'plain' }, piece[1].map((item, i) => h('li', null, h('span', { class: 'dot', 'aria-hidden': 'true' }, numbered ? `${i + 1}.` : '•'), h('div', null, h('p', null, ...inline(item))))));
  });
}
export const clearToast = () => byId('toast').hidePopover();
