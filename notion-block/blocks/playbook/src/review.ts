/** Review: what comes back today, a quick quiz, and the Sunday log. */
import { lateDay, nice } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { all } from './data';
import { many, quiz, review, writeWeek } from './lesson';
import { goal, quizable, readLog, reviewSteps, reviews, weekOf } from './rules';

const page = h('div', { class: 'page sides' });
export function reviewScreen() {
  const now = all();
  const today = lateDay();
  const due = reviews(now);
  const ready = due.filter((d) => d.on <= today);
  const coming = due.filter((d) => d.on > today);
  const known = quizable(now).length;
  const week = weekOf(now, today);
  const log = readLog(week?.words);
  const aim = log.goal || goal(now, today);
  const [first, ...rest] = ready;
  page.replaceChildren(
    h(
      'div',
      { class: 'col' },
      h('div', null, h('h1', { tabindex: '-1' }, 'Review'), h('p', { class: 'soft' }, 'A week, a month and three months after you finish a module.')),
      h(
        'section',
        { class: 'block', 'aria-label': 'Due' },
        first
          ? h('button', { type: 'button', class: 'end ready', onclick: () => review(first) }, h('span', { class: 'soft' }, `Review ${first.nth} of 3`), h('span', { class: 'big' }, first.module.name), h('span', { class: 'soft' }, `${many(reviewSteps(now, first).length, 'question')}, from memory`))
          : h('div', { class: 'end' }, h('span', null, 'Nothing is due'), h('span', { class: 'soft' }, coming[0] ? `${coming[0].module.name} comes back on ${nice(coming[0].on, { month: 'long', day: 'numeric' })}.` : 'Finish a module and it comes back here by itself.')),
        rest.length > 0 && h('ul', { class: 'after' }, rest.map((d) => h('li', null, h('button', { type: 'button', class: 'name', onclick: () => review(d) }, `Then ${d.module.name}`, icon('next'))))),
      ),
      h('section', { class: 'block' }, h('h2', null, 'Quick quiz'), h('p', { class: 'soft' }, known ? 'Five at random, from everything you’ve read.' : 'Read a few ideas first, and then it can ask you about them.'), known > 0 && h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => quiz() }, 'Quiz me'))),
    ),
    h(
      'div',
      { class: 'col low' },
      h(
        'section',
        { class: 'block' },
        h('h2', null, 'Your week'),
        aim ? h('p', { class: 'why pre' }, h('span', { class: 'small soft' }, log.goal ? 'Goal for next week' : 'This week’s goal'), h('br'), aim) : h('p', { class: 'soft' }, 'Six short boxes on Sunday: what you learned, what went wrong, and one goal.'),
        h('div', null, h('button', { type: 'button', class: 'pill', onclick: writeWeek }, week?.words ? 'Change this week’s log' : 'Look back on the week')),
      ),
      ...(coming.length ? [h('section', { class: 'block' }, h('h2', null, 'Coming back'), h('ul', null, coming.map((d) => h('li', null, h('span', null, d.module.name, h('small', { class: 'soft' }, `Review ${d.nth} of 3`)), h('span', { class: 'soft' }, nice(d.on))))))] : []),
    ),
  );
  return page;
}
