/** Find: everything you know about a topic, or anything with these words in it. */
import { h, icon } from '../../today/src/dom';
import { close, openSheet } from '../../today/src/ui';
import { render } from './app';
import { notes, state } from './data';
import { CONCEPT, LOG, about, search, type Note } from './rules';
import { changeCard, changeSort, comesBack, counted, from, many, open, startExplain } from './steps';

/** null is the list of topics, and '' the notes without one. */
let topic: string | null = null;
export const openTopic = (id: string | null) => void ((topic = id), (input.value = ''));

const go = (to: string | null) => {
  openTopic(to);
  render();
  window.scrollTo(0, 0);
};

/* ---------- One note ---------- */
export const reviewDots = (n: Note) => h('i', { class: `ring r${n.reviews.filter(Boolean).length}` });
function noteSheet(n: Note) {
  const card = n.type === CONCEPT;
  const act = (label: string, run: () => void, leaves = true) => h('button', { type: 'button', onclick: () => (leaves && close(), run()) }, label);
  const names = state.topics.filter((t) => n.topics.includes(t.id)).map((t) => t.name);
  openSheet(
    n.name,
    null,
    h('p', { class: 'soft' }, h('span', null, [n.type || 'Not sorted yet', ...names].join(', ')), h('br'), from(n)),
    n.words && h('p', { class: 'answer pre' }, n.words),
    n.questions && h('div', null, h('p', { class: 'small soft' }, 'Open questions'), h('p', { class: 'why pre' }, n.questions)),
    card && h('p', { class: 'soft back' }, reviewDots(n), comesBack(n)),
    h(
      'div',
      { class: 'chips' },
      act('Open note', () => open(n), false),
      card && act(n.words ? 'Change the card' : 'Write the answer', () => changeCard(n)),
      !card && n.type !== LOG && act('Explain it', () => startExplain(n)),
      n.type !== LOG && act('Change type or topic', () => changeSort(n)),
    ),
  );
}
const row = (n: Note, small: string) => h('li', null, h('button', { type: 'button', class: 'name', onclick: () => noteSheet(n) }, n.name, h('small', { class: 'soft' }, small)));
const rows = (all: Note[], small = (n: Note) => `${n.type || 'Not sorted yet'}, ${from(n)}`) => h('ul', null, all.map((n) => row(n, small(n))));

/* ---------- The screens ---------- */
const input = h('input', { type: 'search', placeholder: 'Search your notes', 'aria-label': 'Search your notes', autocomplete: 'off', enterkeyhint: 'search' });
input.addEventListener('input', () => render());
const body = h('div', { class: 'stack' });
const heading = h('h1', null, 'Find anything');
const page = h('div', { class: 'page find' }, heading, input, body);

function topics() {
  const line = (id: string, name: string, all: Note[]) =>
    h('li', null, h('button', { type: 'button', class: 'name', onclick: () => go(id) }, name, h('small', { class: 'soft' }, counted(all) || 'Nothing yet'), icon('next')));
  const none = about(notes(), '');
  return h('ul', null, state.topics.map((t) => line(t.id, t.name, about(notes(), t.id))), none.length > 0 && line('', 'No topic yet', none));
}
function oneTopic(id: string) {
  const all = about(notes(), id);
  const ideas = all.filter((n) => n.type === CONCEPT);
  const open = all.filter((n) => n.questions);
  const rest = all.filter((n) => n.type !== CONCEPT);
  const part = (name: string, content: HTMLElement) => h('section', { class: 'block' }, h('h2', null, name), content);
  return [
    h('div', null, h('button', { type: 'button', class: 'quiet', onclick: () => go(null) }, 'All topics'), h('h1', null, state.topics.find((t) => t.id === id)?.name ?? 'No topic yet')),
    ideas.length ? part('Ideas', rows(ideas, comesBack)) : all.length > 0 && h('p', { class: 'soft' }, 'No ideas yet. Open a note below and choose Explain it.'),
    open.length > 0 && part('Open questions', h('ul', null, open.map((n) => h('li', null, h('button', { type: 'button', class: 'name pre', onclick: () => noteSheet(n) }, n.questions, h('small', { class: 'soft' }, n.name)))))),
    rest.length > 0 && part('Notes', rows(rest)),
    !all.length && h('p', { class: 'soft' }, 'Nothing here yet. Notes you sort into this topic show up here.'),
  ].filter((p): p is HTMLElement => !!p);
}
export function findScreen() {
  const query = input.value.trim();
  heading.hidden = !query && topic !== null; // the topic's own name takes its place
  if (query) {
    const hits = search(notes(), state.topics, query);
    body.replaceChildren(h('p', { class: 'soft', role: 'status' }, hits.length ? many(hits.length, 'note') : 'Nothing with those words. Try fewer of them.'), ...(hits.length ? [rows(hits.slice(0, 50))] : []));
  } else body.replaceChildren(...(topic === null ? [topics()] : oneTopic(topic)));
  return page;
}
