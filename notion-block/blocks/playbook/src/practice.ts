/** Practice: what you do at a keyboard, and one small thing that comes back every week. */
import { lateDay } from '../../today/src/dates';
import { h } from '../../today/src/dom';
import { goTo, quietly } from './app';
import { book, stepsOf, type Module, type Placed } from './book';
import { all, tickWeek } from './data';
import { check, stepList } from './lessons';
import { links } from './rich';
import { begun, practice, weekOf } from './rules';

const page = h('div', { class: 'page sides' });
/** What was ticked while you're here stays in its place, so the list doesn't jump. */
const here = new Set<string>();
export function practiceScreen() {
  const now = all();
  if (!page.isConnected) here.clear();
  const week = weekOf(now, lateDay())?.steps ?? [];
  const mine = book.modules
    .filter((m) => begun(now, m))
    .map((m) => {
      const { ready, later } = practice(now, m);
      for (const s of ready) here.add(`${m.id} ${s.id}`);
      return { m, steps: stepsOf(m).filter((s) => here.has(`${m.id} ${s.id}`)), rest: ready.length, later };
    })
    .filter((x) => x.steps.length || x.later.length);
  const block = (m: Module, steps: Placed[], rest: number, later: Placed[]) =>
    h(
      'section',
      { class: 'block' },
      h('div', { class: 'head' }, h('h2', null, m.name), h('p', { class: 'soft' }, rest ? `${rest} to do` : steps.length ? 'Done' : '')),
      steps.length > 0 && stepList(m, steps, steps.map((s) => s.id)),
      later.length > 0 && h('details', { class: 'group' }, h('summary', null, h('span', null, 'After the next chapters'), h('small', { class: 'soft' }, String(later.length))), stepList(m, later, later.map((s) => s.id))),
      h('div', null, h('button', { type: 'button', class: 'quiet', 'aria-label': `Open ${m.name}`, onclick: () => goTo({ show: 'module', id: m.id }) }, 'Open this module')),
    );
  page.replaceChildren(
    h(
      'div',
      { class: 'col stay' },
      h('div', null, h('h1', { tabindex: '-1' }, 'Practice'), h('p', { class: 'soft' }, 'Do these on your computer, and tick them here.')),
      h(
        'section',
        { class: 'block' },
        h('h2', null, 'This week'),
        h('ul', { class: 'ticks' }, h('li', { class: week.includes('habit') && 'over' }, check(book.habit.name, week.includes('habit'), (on) => quietly(tickWeek('habit', on))), h('div', { class: 'name' }, book.habit.name, h('small', { class: 'soft' }, book.habit.note)))),
        h('details', null, h('summary', null, `Where to do “${book.habit.name}”`), links(book.habit.links)),
      ),
    ),
    h(
      'div',
      { class: 'col' },
      ...mine.map((x) => block(x.m, x.steps, x.rest, x.later)),
      ...(mine.length ? [] : [h('p', { class: 'why' }, 'Code and exercises show up here once you start a module.')]),
      h('section', { class: 'block' }, h('h2', null, 'How to practice'), h('p', null, h('b', null, 'Type it, don’t paste it.'), ' Guess what it does first. Then change one thing, and see if it breaks the way you thought.')),
    ),
  );
  return page;
}
