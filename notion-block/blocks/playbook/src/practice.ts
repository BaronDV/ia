/** Practice: what you do at a keyboard, and the two things that come back every week. */
import { lateDay } from '../../today/src/dates';
import { h } from '../../today/src/dom';
import { goTo, quietly } from './app';
import { book, isReading, stepsOf } from './book';
import { all, tickWeek } from './data';
import { check, stepList } from './lessons';
import { links } from './rich';
import { begun, left, weekOf } from './rules';
import { many } from './lesson';

const page = h('div', { class: 'page sides' });
/** What was ticked while you're here stays in its place, so the list doesn't jump. */
const here = new Set<string>();
export function practiceScreen() {
  const now = all();
  if (!page.isConnected) here.clear();
  const week = weekOf(now, lateDay())?.steps ?? [];
  const build = book.week.find((w) => w.name === 'Build');
  const weekly = (key: string, name: string, note: string) => h('li', { class: week.includes(key) && 'over' }, check(name, week.includes(key), (on) => quietly(tickWeek(key, on))), h('div', { class: 'name' }, name, h('small', { class: 'soft' }, note)));
  const mine = book.modules
    .filter((m) => begun(now, m))
    .map((m) => {
      const rest = left(now, m, (s) => !s.deep && !isReading(s));
      for (const s of rest) here.add(`${m.id} ${s.key}`);
      return { m, steps: stepsOf(m).filter((s) => here.has(`${m.id} ${s.key}`)), rest: rest.length };
    })
    .filter((x) => x.steps.length);
  page.replaceChildren(
    h(
      'div',
      { class: 'col stay' },
      h('div', null, h('h1', { tabindex: '-1' }, 'Practice'), h('p', { class: 'soft' }, 'Do these on your computer, and tick them here.')),
      h(
        'section',
        { class: 'block' },
        h('h2', null, 'This week'),
        h('ul', { class: 'ticks' }, weekly('habit', book.habit.name, book.habit.note), build && weekly('build', `${many(build.hours, 'hour')} on your project`, build.when)),
        h('details', null, h('summary', null, `Where to do “${book.habit.name}”`), links(book.habit.links)),
      ),
    ),
    h(
      'div',
      { class: 'col' },
      ...mine.map(({ m, steps, rest }) =>
        h('section', { class: 'block' }, h('div', { class: 'head' }, h('h2', null, m.name), h('p', { class: 'soft' }, rest ? `${rest} to do` : 'Done')), stepList(m, steps), h('div', null, h('button', { type: 'button', class: 'quiet', 'aria-label': `Open ${m.name}`, onclick: () => goTo({ show: 'module', id: m.id }) }, 'Open this module'))),
      ),
      ...(mine.length ? [] : [h('p', { class: 'why' }, 'Code and exercises show up here once you start a module.')]),
      h('section', { class: 'block' }, h('h2', null, 'How to practice'), h('p', null, h('b', null, 'Type it, don’t paste it.'), ' Guess what it does first. Then change one thing, and see if it breaks the way you thought.')),
    ),
  );
  return page;
}
