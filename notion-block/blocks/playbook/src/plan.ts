/** Plan: how far you are, the next milestones, the big project, and the pages to read. */
import { h, icon } from '../../today/src/dom';
import { goTo, quietly } from './app';
import { book, pageOf, plain, stepsOf, type Check } from './book';
import { all, tickPlan } from './data';
import { bar, many, part } from './lesson';
import { check } from './lessons';
import { draw, inline } from './rich';
import { PLAN, finished, has, reading } from './rules';

const checks = (items: Check[]) =>
  h(
    'ul',
    { class: 'ticks' },
    items.map((c) => {
      const on = has(all(), PLAN, c.id);
      return h('li', { class: on && 'over' }, check(plain(c.text), on, (to) => quietly(tickPlan(c.id, to))), h('div', { class: 'name' }, ...inline(c.text)));
    }),
  );
/** Every goal in the pages, the next ones first. */
const goals = () => book.pages.flatMap((p) => p.text.flatMap((piece) => (piece[0] === 'checks' ? piece[1] : [])));
const built = (name: string) => book.modules.some((m) => stepsOf(m).some((s) => s.kind === 'exercise' && s.version === name && has(all(), m.id, s.id)));

const plan = h('div', { class: 'page sides' });
/** A milestone you tick stays in its place until you leave. */
const here = new Set<string>();
export function planScreen() {
  if (!plan.isConnected) here.clear();
  const now = all();
  const you = reading(now) ?? book.modules.find((m) => !finished(now, m));
  const open = goals().filter((c) => !has(now, PLAN, c.id) || here.has(c.id)).slice(0, 3);
  for (const c of open) here.add(c.id);
  plan.replaceChildren(
    h(
      'div',
      { class: 'col' },
      h('div', null, h('h1', { tabindex: '-1' }, 'The plan'), h('p', { class: 'soft' }, you ? `You’re at ${you.label}, ${you.name}.` : 'You’ve finished every module.')),
      ...(open.length ? [h('section', { class: 'block' }, h('h2', null, 'Next milestones'), checks(open))] : []),
      h(
        'section',
        { class: 'block' },
        h('h2', null, 'How far you are'),
        h(
          'ul',
          null,
          book.phases.map((phase, i) => {
            const sums = book.modules.filter((m) => m.phase === i).map((m) => (finished(now, m) ? { done: 1, all: 1 } : part(m)));
            const done = sums.reduce((sum, p) => sum + p.done / p.all, 0);
            return h('li', null, h('div', { class: 'bared' }, h('span', null, phase.name), h('small', { class: 'soft' }, `${sums.filter((p) => p.done === p.all).length} of ${many(sums.length, 'module')}`), bar(done, sums.length)));
          }),
        ),
      ),
      ...(book.stops.length ? [h('section', { class: 'block' }, h('h2', null, 'Dates that won’t move'), h('ul', null, book.stops.map((s) => h('li', null, h('span', null, s.name), h('span', { class: 'soft' }, s.when)))))] : []),
    ),
    h(
      'div',
      { class: 'col low' },
      ...(book.versions.length
        ? [
            h(
              'section',
              { class: 'block' },
              h('div', { class: 'head' }, h('h2', null, 'Your project'), h('p', { class: 'soft' }, `${book.versions.filter((v) => built(v.name)).length} of ${many(book.versions.length, 'version')}`)),
              h('ul', { class: 'versions' }, book.versions.map((v) => h('li', { class: built(v.name) && 'over' }, h('b', null, v.name), h('div', null, h('p', null, ...inline(v.adds)), h('small', { class: 'soft' }, v.proves)), built(v.name) && h('span', { class: 'hide' }, 'Done')))),
            ),
          ]
        : []),
      h('section', { class: 'block' }, h('h2', null, 'Read'), h('ul', null, book.pages.map((p) => h('li', null, h('button', { type: 'button', class: 'name', onclick: () => goTo({ show: 'page', id: p.id }) }, p.name, icon('next')))))),
    ),
  );
  return plan;
}

const page = h('div', { class: 'page note' });
export function pageScreen(id: string) {
  const p = pageOf(id)!;
  page.replaceChildren(h('h1', { tabindex: '-1' }, p.name), h('div', { class: 'text' }, ...draw(p.text, checks)));
  return page;
}
