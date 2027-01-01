/** Review: what comes back today, other ways to practice remembering, and the week's log. */
import { lateDay, nice } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { goTo } from './app';
import { book, type Exam } from './book';
import { all } from './data';
import { bestOf, marksOf, questionsIn } from './marks';
import { goOver, interview, many, quiz, review, solve, writeWeek } from './lesson';
import { cases, goal, has, interviews, missed, quizable, readLog, reviewSteps, reviews, weekOf } from './rules';

function standing(exam: Exam) {
  const marks = marksOf(all(), exam);
  const best = bestOf(marks);
  if (marks.open) return `You’re in the middle of it, ${many(marks.open.asked.filter((a) => a.pick !== undefined).length, 'answer')} so far`;
  return marks.right.size ? `${marks.right.size} of ${questionsIn(exam).length} right${best ? `, best full exam ${best.right} of ${best.of}` : ''}` : `${questionsIn(exam).length} questions, by topic or as a full exam`;
}
const page = h('div', { class: 'page sides' });
export function reviewScreen() {
  const now = all();
  const today = lateDay();
  const due = reviews(now);
  const ready = due.filter((d) => d.on <= today);
  const coming = due.filter((d) => d.on > today);
  const known = quizable(now).length;
  const again = missed(now).length;
  const talks = interviews(now);
  const broken = cases(now);
  const fresh = (from: typeof talks) => from.filter(({ module, step }) => !has(now, module.id, step.id)).length;
  const game = (name: string, says: string, run: () => void) => h('li', null, h('button', { type: 'button', class: 'name', onclick: run }, h('span', null, name), h('small', { class: 'soft' }, says), icon('next')));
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
      h(
        'section',
        { class: 'block' },
        h('h2', null, 'Practice remembering'),
        h(
          'ul',
          { class: 'games' },
          again > 0 && game('Go over what you missed', `${many(again, 'thing')} that wasn’t clear or went wrong`, goOver),
          known > 0 && game('Quick quiz', 'Five at random, from everything you’ve read', quiz),
          broken.length > 0 && game('Fix a broken pipeline', fresh(broken) ? `${fresh(broken)} of ${broken.length} still to solve` : 'You’ve solved them all. Try one again', solve),
          talks.length > 0 && game('Interview practice', fresh(talks) ? `${fresh(talks)} of ${many(talks.length, 'question')} still new to you` : `${many(talks.length, 'question')}, three at a time`, interview),
        ),
        !known && !broken.length && !talks.length && h('p', { class: 'soft' }, 'Read a few ideas first, and then it can ask you about them.'),
      ),
      book.exams && h('section', { class: 'block' }, h('h2', null, 'Exam practice'), h('ul', { class: 'games' }, book.exams.map((exam) => game(exam.name, standing(exam), () => goTo({ show: 'exam', id: exam.key }))))),
    ),
    h(
      'div',
      { class: 'col low' },
      h(
        'section',
        { class: 'block' },
        h('h2', null, 'Your week'),
        aim ? h('p', { class: 'why pre' }, h('span', { class: 'small soft' }, log.goal ? 'Goal for next week' : 'This week’s goal'), h('br'), aim) : h('p', { class: 'soft' }, 'Six short boxes: what you learned, what went wrong, and one goal. Once a week, on any day you like.'),
        h('div', null, h('button', { type: 'button', class: 'pill', onclick: writeWeek }, week?.words ? 'Change this week’s log' : 'Look back on the week')),
      ),
      ...(coming.length ? [h('section', { class: 'block' }, h('h2', null, 'Coming back'), h('ul', null, coming.map((d) => h('li', null, h('span', null, d.module.name, h('small', { class: 'soft' }, `Review ${d.nth} of 3`)), h('span', { class: 'soft' }, nice(d.on))))))] : []),
    ),
  );
  return page;
}
