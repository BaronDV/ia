/** Draws the text of a note. Words always go in as words, never as markup, whatever the note says. */
import { nice } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { idIn } from '../../../src/prompts';
import { bits, plain, type Bit, type Block } from './markdown';

export type Ways = {
  /** The name of a note this app knows, or nothing. */
  name?: (id: string) => string | undefined;
  go?: (id: string) => void;
  change?: (block: Block) => void;
  tick?: (block: Block) => void;
};
type Kid = Node | string;

export function inline(all: Bit[], ways: Ways = {}): Kid[] {
  return all.map((bit): Kid => {
    if (bit.is === 'text') return bit.text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (day) => (Number.isNaN(Date.parse(day)) ? day : nice(day, { month: 'short', day: 'numeric', year: 'numeric' })));
    if (bit.is === 'break') return h('br');
    if ('text' in bit) return h('code', null, bit.text);
    if (bit.is !== 'link') return h(bit.is, null, ...inline(bit.bits, ways));
    const id = idIn(bit.url);
    const name = id ? ways.name?.(id) : undefined;
    const words = bit.bits.length ? inline(bit.bits, ways) : [name ?? 'a page'];
    if (name && ways.go) return h('button', { type: 'button', class: 'link', onclick: (e: Event) => (e.stopPropagation(), ways.go!(id)) }, ...words);
    // A block can't open other sites, so this only shows that there is a link.
    return h('span', { class: 'link', title: bit.url }, ...words);
  });
}

const broken = (text: string) => h('p', { class: 'soft other' }, text);
function picture(block: Block) {
  const name = plain(bits(block.text));
  const image = h('img', { src: block.extra, alt: name || 'A picture in this note', loading: 'lazy' });
  const el = h('figure', null, image, name && h('figcaption', { class: 'soft small' }, name));
  image.addEventListener('error', () => el.replaceWith(broken('A picture. Open the note in Notion to see it.')));
  return el;
}

export function draw(blocks: Block[], ways: Ways = {}): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const block of blocks) {
    const words = () => inline(bits(block.text), ways);
    const kids = () => draw(block.kids, ways);
    /** The words, which you can tap to change when that is safe. */
    const line = <K extends 'p' | 'h2' | 'h3' | 'h4' | 'div'>(tag: K) => {
      const el = h(tag, null, ...words());
      if (!block.raw || !ways.change) return el;
      const change = () => ways.change!(block);
      el.classList.add('line-of');
      // Not while selecting text to copy.
      el.addEventListener('click', () => getSelection()?.isCollapsed !== false && change());
      el.append(h('button', { type: 'button', class: 'pen', 'aria-label': `Change “${plain(bits(block.text)).slice(0, 60)}”`, onclick: (e: Event) => (e.stopPropagation(), change()) }, 'Change'));
      return el;
    };
    if (block.kind === 'list' || block.kind === 'number' || block.kind === 'todo') {
      const mark =
        block.kind === 'todo'
          ? h('button', { type: 'button', class: 'check', role: 'checkbox', 'aria-checked': String(!!block.done), 'aria-label': plain(bits(block.text)) || 'To-do', disabled: !block.raw || !ways.tick, onclick: () => ways.tick!(block) }, h('i', null, block.done && icon('tick')))
          : h('span', { class: 'dot', 'aria-hidden': 'true' }, block.extra ?? '•');
      const item = h('li', { class: `${block.kind}${block.done ? ' over' : ''}` }, mark, h('div', null, line('div'), ...kids()));
      const last = out.at(-1);
      if (last?.tagName === 'UL') last.append(item);
      else out.push(h('ul', null, item));
    } else if (block.kind === 'h1') out.push(line('h2'));
    else if (block.kind === 'h2') out.push(line('h3'));
    else if (block.kind === 'h3' || block.kind === 'h4') out.push(line('h4'));
    else if (block.kind === 'text') out.push(line('p'), ...kids());
    else if (block.kind === 'quote') out.push(h('blockquote', null, line('p'), ...kids()));
    else if (block.kind === 'callout') out.push(h('aside', { class: 'callout' }, block.extra && /^\p{Extended_Pictographic}/u.test(block.extra) && h('span', { 'aria-hidden': 'true' }, block.extra), h('div', null, ...kids())));
    else if (block.kind === 'toggle') out.push(h('details', null, h('summary', null, ...words()), ...kids()));
    else if (block.kind === 'code' || block.kind === 'math') out.push(h('pre', { tabindex: '0' }, h('code', null, block.text)));
    else if (block.kind === 'rule') out.push(h('hr'));
    else if (block.kind === 'image') out.push(block.extra?.startsWith('https://') ? picture(block) : broken('A picture. Open the note in Notion to see it.'));
    else if (block.kind === 'table') {
      const [head = [], ...rows] = block.rows!;
      const cell = (tag: 'th' | 'td') => (text: string) => h(tag, null, ...inline(bits(text), ways));
      out.push(h('div', { class: 'wide', tabindex: '0', role: 'group', 'aria-label': 'Table' }, h('table', null, h('thead', null, h('tr', null, head.map(cell('th')))), h('tbody', null, rows.map((r) => h('tr', null, r.map(cell('td'))))))));
    } else if (block.kind === 'group') out.push(...kids());
    else out.push(broken(`${block.text ? `${plain(bits(block.text))}. ` : ''}Open the note in Notion to see this ${block.extra}.`));
  }
  return out;
}
