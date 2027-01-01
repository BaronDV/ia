/** Progress: where you are in your courses, and how well you know each topic. */
import { h } from '../../today/src/dom';
import { toast } from '../../today/src/ui';
import { goTo, quietly } from './app';
import { courses, notes, setCourse, state } from './data';
import { openTopic, reviewDots } from './find';
import { DONE, NOW, PLANNED, concepts, live, type Course } from './rules';
import { counted, many } from './steps';

function move(c: Course, to: string, said: string) {
  quietly(setCourse(c, to));
  toast(said, 'Undo', () => quietly(setCourse(c, c.status)));
}
function course(c: Course) {
  const mine = live(notes()).filter((n) => n.courses.includes(c.id));
  return h(
    'li',
    null,
    h('span', null, c.name, h('small', { class: 'soft' }, counted(mine) || 'No notes yet')),
    h('button', { type: 'button', class: 'pill', 'aria-label': `Finish ${c.name}`, onclick: () => move(c, DONE, `${c.name} finished`) }, 'Finish'),
  );
}
const starter = (c: Course) =>
  h('li', null, h('span', null, c.name), h('button', { type: 'button', class: 'pill', 'aria-label': `Start ${c.name}`, onclick: () => move(c, NOW, `${c.name} started`) }, 'Start'));

/** A kind of course you go through one by one, like modules. */
function series(type: string, all: Course[]) {
  const begun = all.filter((c) => c.status === DONE || c.status === NOW).length;
  const following = all.find((c) => c.status === PLANNED);
  const mark = (c: Course) => h('i', { class: c.status === DONE ? 'on' : c.status === NOW ? 'now' : '' });
  return h(
    'section',
    { class: 'block' },
    h('div', { class: 'head' }, h('h2', null, type), h('p', { class: 'soft' }, `${begun} of ${all.length}`)),
    h('div', { class: 'steps', role: 'img', 'aria-label': `${all.filter((c) => c.status === DONE).length} finished, ${all.filter((c) => c.status === NOW).length} in progress, ${all.filter((c) => c.status === PLANNED).length} to go` }, all.map(mark)),
    following && h('ul', null, starter(following)),
  );
}

const page = h('div', { class: 'page' });
/** Stays open while the rest of the page changes. */
let shown = false;
export function progressScreen() {
  const all = courses();
  const now = all.filter((c) => c.status === NOW);
  const types = [...new Set(all.map((c) => c.type))].filter(Boolean);
  const lined = types
    .map((type) => ({ type, all: all.filter((c) => c.type === type && [PLANNED, NOW, DONE].includes(c.status)) }))
    .filter((t) => t.all.length >= 4 && t.all.some((c) => c.status === PLANNED) && t.all.some((c) => c.status !== PLANNED));
  const offered = new Set(lined.map((t) => t.all.find((c) => c.status === PLANNED)!.id));
  const planned = all.filter((c) => c.status === PLANNED && !offered.has(c.id));
  const ideas = concepts(notes());
  const solid = ideas.filter((n) => n.reviews.every(Boolean)).length;
  const topics = state.topics.map((t) => ({ ...t, ideas: ideas.filter((n) => n.topics.includes(t.id)).reverse() })).sort((a, b) => b.ideas.length - a.ideas.length);
  const more = h('details', { open: shown }, h('summary', null, 'Start something else'), h('ul', null, planned.map(starter)));
  more.addEventListener('toggle', () => (shown = more.open));
  page.replaceChildren(
    h('div', null, h('h1', null, ideas.length ? many(ideas.length, 'idea') : 'No ideas yet'), h('p', { class: 'soft' }, ideas.length ? `in your own words. ${solid ? `${solid} passed all three reviews.` : 'Three reviews make one stick.'}` : 'Explain one thing from class and it shows up here.')),
    h(
      'section',
      { class: 'block' },
      h('h2', null, 'Topics'),
      h(
        'ul',
        null,
        topics.map((t) => {
          const done = t.ideas.filter((n) => n.reviews.every(Boolean)).length;
          return h('li', null, h('button', { type: 'button', class: 'name topic', onclick: () => (openTopic(t.id), goTo('find')) }, h('span', null, t.name), t.ideas.length ? h('span', { class: 'rings', role: 'img', 'aria-label': `${many(t.ideas.length, 'idea')}, ${done} passed all three reviews` }, t.ideas.slice(-12).map(reviewDots)) : h('span', { class: 'soft small' }, 'No ideas yet')));
        }),
      ),
    ),
    h('section', { class: 'block' }, h('h2', null, 'In progress'), now.length ? h('ul', null, now.map(course)) : h('p', { class: 'soft' }, 'Nothing right now. Start one below.')),
    ...lined.map((t) => series(t.type, t.all)),
    ...(planned.length ? [more] : []),
  );
  return page;
}
