/** Progress: a bar for this week, for each course, and for each topic. */
import { lateDay } from '../../today/src/dates';
import { h } from '../../today/src/dom';
import { toast } from '../../today/src/ui';
import { goTo, quietly } from './app';
import { courses, notes, setCourse, state } from './data';
import { openTopic } from './find';
import { DONE, NOW, PLANNED, concepts, courseDone, series, thisWeek, topicDone, week, type Course } from './rules';
import { many } from './steps';

function move(c: Course, to: string, said: string) {
  quietly(setCourse(c, to));
  toast(said, 'Undo', () => quietly(setCourse(c, c.status)));
}
const bar = (done: number, all: number) => h('span', { class: 'line', 'aria-hidden': 'true' }, h('b', { style: `width:${all ? (done / all) * 100 : 0}%` }));
function course(c: Course) {
  const { done, all } = courseDone(notes(), c.id);
  return h(
    'li',
    null,
    h('span', { class: 'bared' }, h('span', null, c.name), h('small', { class: 'soft' }, all ? `${done} of ${many(all, 'class note')} explained` : 'No class notes yet'), bar(done, all)),
    h('button', { type: 'button', class: 'pill', 'aria-label': `Finish ${c.name}`, onclick: () => move(c, DONE, `${c.name} finished`) }, 'Finish'),
  );
}
const starter = (c: Course) =>
  h('li', null, h('span', null, c.name), h('button', { type: 'button', class: 'pill', 'aria-label': `Start ${c.name}`, onclick: () => move(c, NOW, `${c.name} started`) }, 'Start'));
/** A kind of course you go through one by one, like modules. */
function oneByOne({ type, all, begun, done }: ReturnType<typeof series>[number]) {
  const now = begun - done;
  const mark = (c: Course) => h('i', { class: c.status === DONE ? 'on' : c.status === NOW ? 'now' : '' });
  return h(
    'section',
    { class: 'block' },
    h('div', { class: 'head' }, h('h2', null, type), h('p', { class: 'soft' }, `${begun} of ${all.length}`)),
    h('div', { class: 'steps', role: 'img', 'aria-label': `${done} finished, ${now} in progress, ${all.length - begun} to go` }, all.map(mark)),
    h('ul', null, starter(all.find((c) => c.status === PLANNED)!)),
  );
}

const page = h('div', { class: 'page' });
/** Stays open while the rest of the page changes. */
let shown = false;
export function progressScreen() {
  const all = courses();
  const now = all.filter((c) => c.status === NOW);
  const lined = series(all);
  const offered = new Set(lined.map((t) => t.all.find((c) => c.status === PLANNED)!.id));
  const planned = all.filter((c) => c.status === PLANNED && !offered.has(c.id));
  const ideas = concepts(notes());
  const solid = ideas.filter((n) => n.reviews.every(Boolean)).length;
  const topics = state.topics.map((t) => ({ ...t, ...topicDone(notes(), t.id) })).sort((a, b) => b.ideas - a.ideas);
  const today = lateDay();
  const wrote = thisWeek(notes(), today).length;
  const parts = week(notes(), today);
  const more = h('details', { open: shown }, h('summary', null, 'Start something else'), h('ul', null, planned.map(starter)));
  more.addEventListener('toggle', () => (shown = more.open));
  page.replaceChildren(
    h('div', null, h('h1', null, ideas.length ? many(ideas.length, 'idea') : 'No ideas yet'), h('p', { class: 'soft' }, ideas.length ? `in your own words. ${solid ? `${solid} passed all three reviews.` : 'Three reviews make one stick.'}` : 'Explain one thing from class and it shows up here.')),
    h(
      'section',
      { class: 'block' },
      h('div', { class: 'head' }, h('h2', null, 'This week'), h('p', { class: 'soft' }, `${parts.filter((p) => p.done).length} of ${parts.length}`)),
      h('div', { class: 'quarters' }, parts.map((p) => h('span', { class: p.done && 'on' }, h('i'), p.name, p.done && h('span', { class: 'hide' }, ', done')))),
      h('p', { class: 'soft' }, wrote ? `You wrote ${many(wrote, 'note')}.` : 'Nothing written yet.'),
    ),
    h('section', { class: 'block' }, h('h2', null, 'In progress'), now.length ? h('ul', null, now.map(course)) : h('p', { class: 'soft' }, 'Nothing right now. Start one below.')),
    ...lined.map(oneByOne),
    ...(planned.length ? [more] : []),
    h(
      'section',
      { class: 'block' },
      h('h2', null, 'Topics'),
      h(
        'ul',
        null,
        topics.map((t) =>
          h(
            'li',
            null,
            h('button', { type: 'button', class: 'name bared', onclick: () => (openTopic(t.id), goTo('notes')) }, h('span', null, t.name), h('small', { class: 'soft' }, t.ideas ? `${many(t.ideas, 'idea')}, ${t.done} of ${t.all} reviews passed` : 'No ideas yet'), bar(t.done, t.all)),
          ),
        ),
      ),
    ),
  );
  return page;
}
