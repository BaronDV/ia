/** Notes: the newest ones, everything about a topic or from a course, or anything with these words in it. */
import { h, icon } from '../../today/src/dom';
import { readNote, render } from './app';
import { courses, notes, state } from './data';
import { canHelp } from './helper';
import { noteRow } from './note';
import { CONCEPT, DONE, NOW, about, inCourse, recent, search, unsorted, type Note } from './rules';
import { comesBack, counted, from, many, startSort } from './steps';
import { startQuiz } from './study';

const BY = { recent: 'Newest', topics: 'Topics', courses: 'Courses' };
let by: keyof typeof BY = 'recent';
/** One topic or course. An empty ID is the notes without a topic. */
let group: { kind: 'topics' | 'courses'; id: string } | null = null;
let most = 15;

const go = (kind: 'topics' | 'courses', id: string) => {
  group = { kind, id };
  by = kind;
  input.value = '';
  render();
  window.scrollTo(0, 0);
};
export const openTopic = (id: string) => void ((group = { kind: 'topics', id }), (by = 'topics'), (input.value = ''));
/** Leaves the topic you're in. Says whether there was one to leave. */
export function showAll(look = false) {
  const was = !!group;
  if (!look) group = null;
  return was;
}

const input = h('input', { type: 'search', placeholder: 'Search your notes', 'aria-label': 'Search your notes', autocomplete: 'off', enterkeyhint: 'search' });
input.addEventListener('input', () => render());
const heading = h('h1', null, 'Notes');
const tabs = h('nav', { 'aria-label': 'Show notes by' });
const body = h('div', { class: 'stack' });
const page = h('div', { class: 'page find' }, heading, input, tabs, body);

const small = (n: Note) => `${n.type || 'Not sorted yet'}, ${from(n)}`;
const rows = (all: Note[], say = small) => h('ul', null, all.map((n) => noteRow(n, say(n))));
const part = (name: string, ...content: Parameters<typeof h>[2][]) => h('section', { class: 'block' }, h('h2', null, name), ...content);

function newest() {
  const all = recent(notes());
  const sort = unsorted(notes()).length;
  return [
    sort > 0 && h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => startSort() }, `Sort ${many(sort, 'note')}`)),
    all.length > 0 ? rows(all.slice(0, most)) : h('p', { class: 'soft' }, 'No notes yet. Write your first one from Home.'),
    all.length > most && h('div', null, h('button', { type: 'button', class: 'quiet', onclick: () => ((most += 30), render()) }, 'Show more')),
  ];
}
const line = (kind: 'topics' | 'courses', id: string, name: string, all: Note[], more = '') =>
  h('li', null, h('button', { type: 'button', class: 'name', onclick: () => go(kind, id) }, name, h('small', { class: 'soft' }, [more, counted(all) || 'Nothing yet'].filter(Boolean).join(', ')), icon('next')));
function topics() {
  const none = about(notes(), '');
  return [h('ul', null, state.topics.map((t) => line('topics', t.id, t.name, about(notes(), t.id))), none.length > 0 && line('topics', '', 'No topic yet', none))];
}
function byCourse() {
  const order = (status: string) => (status === NOW ? 0 : status === DONE ? 1 : 2);
  const all = courses().map((c) => ({ ...c, notes: inCourse(notes(), c.id) })).filter((c) => c.status === NOW || c.notes.length);
  return [
    all.length > 0
      ? h('ul', null, all.sort((a, b) => order(a.status) - order(b.status)).map((c) => line('courses', c.id, c.name, c.notes, c.status === DONE ? 'Finished' : '')))
      : h('p', { class: 'soft' }, 'No courses yet. Start one from Progress.'),
  ];
}
function inside({ kind, id }: NonNullable<typeof group>) {
  const all = kind === 'topics' ? about(notes(), id) : inCourse(notes(), id);
  const ideas = all.filter((n) => n.type === CONCEPT);
  const open = all.filter((n) => n.questions);
  const rest = all.filter((n) => n.type !== CONCEPT);
  return [
    canHelp && all.length > 0 && !(kind === 'topics' && !id) && h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => startQuiz(all) }, 'Quiz me on this')),
    ideas.length ? part('Ideas', rows(ideas, comesBack)) : all.length > 0 && h('p', { class: 'soft' }, 'No ideas yet. Open a note below and choose Explain it.'),
    open.length > 0 && part('Open questions', h('ul', null, open.map((n) => h('li', null, h('button', { type: 'button', class: 'name pre', onclick: () => readNote(n.id) }, n.questions, h('small', { class: 'soft' }, n.name)))))),
    rest.length > 0 && part('Notes', rows(rest)),
    !all.length && h('p', { class: 'soft' }, 'Nothing here yet. Notes you sort into this show up here.'),
  ];
}
export function notesScreen() {
  const query = input.value.trim();
  const name = group && ((group.kind === 'topics' ? state.topics : courses()).find((t) => t.id === group!.id)?.name ?? 'No topic yet');
  heading.textContent = (!query && name) || 'Notes';
  tabs.hidden = !!query || !!group;
  tabs.replaceChildren(...(Object.keys(BY) as (keyof typeof BY)[]).map((key) => h('button', { type: 'button', 'aria-current': by === key && 'true', onclick: () => ((by = key), render()) }, BY[key])));
  const hits = query ? search(notes(), state.topics, query) : [];
  const shown = query
    ? [h('p', { class: 'soft', role: 'status' }, hits.length ? many(hits.length, 'note') : 'Nothing with those words. Try fewer of them.'), hits.length > 0 && rows(hits.slice(0, 50))]
    : group
      ? inside(group)
      : { recent: newest, topics, courses: byCourse }[by]();
  body.replaceChildren(...shown.filter((el): el is HTMLElement => !!el));
  return page;
}
