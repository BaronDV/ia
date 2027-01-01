/** Small pictures made from data. The words in them are real text, so they can be read out, and they follow the colors of the page. */
import { h } from '../../today/src/dom';
import type { Picture } from './book';

const NS = 'http://www.w3.org/2000/svg';
const svg = (name: string, attributes: Record<string, string | number>, ...kids: Element[]) => {
  const el = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, String(value));
  el.append(...kids);
  return el;
};
const hide = (words: string) => h('span', { class: 'hide' }, words);
/** A picture on its own line, with what it shows said out loud. */
const figure = (kind: string, ...kids: (Node | string | false)[]) => h('figure', { class: `picture ${kind}` }, ...kids);

function flow({ steps }: Extract<Picture, { kind: 'flow' }>) {
  return figure('flow', h('ol', null, steps.map((s) => h('li', null, h('b', null, s.name), s.note && h('small', null, s.note)))));
}

/** Every line is this high, so the arrows know where to go. */
const LINE = 52;
function points({ from, to }: Extract<Picture, { kind: 'points' }>) {
  const size = Math.max(from.length, to.length) * LINE;
  const middle = (at: number, of: number) => (size - of * LINE) / 2 + at * LINE + LINE / 2;
  const arrows = from.map(([, place], i) => {
    const [y1, y2] = [middle(i, from.length), middle(place, to.length)];
    return svg('g', {}, svg('path', { d: `M2 ${y1}C26 ${y1} 26 ${y2} 50 ${y2}` }), svg('path', { d: `M46 ${y2 - 5}l6 5l-6 5` }));
  });
  return figure(
    'points',
    hide(`${from.map(([name, place]) => `${name} points at ${to[place]}`).join('. ')}.`),
    h(
      'div',
      { 'aria-hidden': 'true' },
      h('ul', { class: 'names' }, from.map(([name]) => h('li', null, h('span', null, name)))),
      svg('svg', { width: 56, height: size, viewBox: `0 0 56 ${size}` }, ...arrows) as unknown as HTMLElement,
      h('ul', { class: 'things' }, to.map((thing) => h('li', null, h('span', null, thing)))),
    ),
  );
}

function change({ does, before, after }: Extract<Picture, { kind: 'change' }>) {
  const had = new Set(before.rows.map((row) => row.join('\n')));
  const table = (name: string, { head, rows }: typeof before, marks: boolean) =>
    h(
      'div',
      { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': name },
      h('table', null, h('caption', null, name), h('thead', null, h('tr', null, head.map((cell) => h('th', { scope: 'col' }, cell)))), h('tbody', null, rows.map((row) => h('tr', { class: marks && !had.has(row.join('\n')) && 'new' }, row.map((cell) => h('td', null, cell)))))),
    );
  return figure('change', table('Before', before, false), h('p', { class: 'does' }, does), table('After', after, before.head.join() === after.head.join()));
}

function time({ lanes }: Extract<Picture, { kind: 'time' }>) {
  const long = Math.max(...lanes.map((lane) => lane.parts.reduce((sum, [size]) => sum + size, 0)));
  return figure(
    'time',
    h(
      'dl',
      null,
      lanes.map((lane) =>
        h(
          'div',
          null,
          h('dt', null, lane.name),
          h('dd', null, lane.parts.map(([size, what]) => h('span', { class: what ? 'busy' : 'idle', style: `width:${(size / long) * 100}%` }, what || hide('waiting')))),
        ),
      ),
    ),
    lanes.some((lane) => lane.parts.some(([, what]) => !what)) && h('figcaption', { class: 'small soft', 'aria-hidden': 'true' }, h('i', { class: 'busy' }), 'working', h('i', { class: 'idle' }), 'waiting'),
  );
}

export function picture(p: Picture) {
  if (p.kind === 'flow') return flow(p);
  if (p.kind === 'points') return points(p);
  return p.kind === 'change' ? change(p) : time(p);
}
