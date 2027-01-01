/** Plan: where you are in the year, this month's goals, the big project, and the pages to read. */
import { lateDay, nice } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { goTo, quietly } from './app';
import { book, pageOf, plain, stepsOf, type Check, type Text } from './book';
import { all, tickPlan } from './data';
import { bar, many, part } from './lesson';
import { check } from './lessons';
import { draw, inline } from './rich';
import { PLAN, finished, has, planned, reading } from './rules';

const checks = (items: Check[]) =>
  h(
    'ul',
    { class: 'ticks' },
    items.map((c) => {
      const on = has(all(), PLAN, c.id);
      return h('li', { class: on && 'over' }, check(plain(c.text), on, (to) => quietly(tickPlan(c.id, to))), h('div', { class: 'name' }, ...inline(c.text)));
    }),
  );
/** Goals that open with a month, like "Jan 2027." */
const monthly = () => book.pages.flatMap((p) => p.text.flatMap((piece) => (piece[0] === 'checks' ? piece[1] : []))).filter((c) => typeof c.text !== 'string');
const month = (c: Check) => plain([(c.text as Exclude<Text, string>)[0]!]);
const built = (name: string) => book.modules.some((m) => stepsOf(m).some((s) => s.kind === 'exercise' && s.version === name && has(all(), m.id, s.key)));

const from = book.phases[0]!.when;
const to = book.stops.at(-1)?.when ?? book.phases.at(-1)!.when;
const year = (when: string) => when.match(/\d{4}$/)?.[0] ?? '';
/** "Nov – Dec 2026" and "Aug 2027" make "Nov 2026 to Aug 2027". */
const start = from.split(/ [–-] /)[0]!;
const span = `${start}${/\d{4}/.test(start) || year(from) === year(to) ? '' : ` ${year(from)}`} to ${to}`;

const plan = h('div', { class: 'page sides' });
export function planScreen() {
  const today = lateDay();
  const now = all();
  const inPlan = planned(today);
  const you = reading(now) ?? book.modules.find((m) => !finished(now, m));
  const behind = you && inPlan.length > 0 && you.to < today;
  const goals = monthly().filter((c) => month(c).includes(nice(today, { month: 'short', year: 'numeric' })));
  plan.replaceChildren(
    h(
      'div',
      { class: 'col' },
      h('div', null, h('h1', { tabindex: '-1' }, 'The plan'), h('p', { class: 'soft' }, span)),
      h(
        'section',
        { class: 'block' },
        h('h2', null, 'Right now'),
        h(
          'ul',
          null,
          inPlan.length > 0 && h('li', null, h('span', null, h('small', { class: 'soft' }, 'In the plan'), inPlan.map((m) => m.name).join(', '))),
          you && h('li', null, h('span', null, h('small', { class: 'soft' }, 'You'), you.name)),
        ),
        behind && pageOf('checkpoints') && h('div', null, h('button', { type: 'button', class: 'quiet', onclick: () => goTo({ show: 'page', id: 'checkpoints' }) }, 'What to skip when you’re behind')),
      ),
      ...(goals.length ? [h('section', { class: 'block' }, h('h2', null, nice(today, { month: 'long' })), checks(goals))] : []),
      h(
        'section',
        { class: 'block' },
        h('h2', null, 'Phases'),
        h(
          'ul',
          null,
          book.phases.map((phase, i) => {
            const sums = book.modules.filter((m) => m.phase === i).map((m) => (finished(now, m) ? { done: 1, all: 1 } : part(m)));
            const done = sums.reduce((sum, p) => sum + p.done / p.all, 0);
            return h('li', null, h('div', { class: 'bared' }, h('span', null, phase.name), h('small', { class: 'soft' }, phase.when), bar(done, sums.length)));
          }),
        ),
      ),
      ...(book.stops.length ? [h('section', { class: 'block' }, h('h2', null, 'Big moments'), h('ul', null, book.stops.map((s) => h('li', null, h('span', null, s.name), h('span', { class: 'soft' }, s.when)))))] : []),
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
              h('ul', { class: 'versions' }, book.versions.map((v) => h('li', { class: built(v.name) && 'over' }, h('b', null, v.name), h('div', null, h('p', null, ...inline(v.adds)), h('small', { class: 'soft' }, `${v.month} · ${v.proves}`)), built(v.name) && h('span', { class: 'hide' }, 'Done')))),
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
