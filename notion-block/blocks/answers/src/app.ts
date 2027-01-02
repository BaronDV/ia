import { h } from '../../today/src/dom';
import { answered, questions, state, watch, WHO, year, type Who } from './data';

let root: HTMLElement;
let names: Record<Who, string>;
/** The cover, then one screen for each question, their resolutions, what they share, and everything on one page. */
type Screen = { id: string; ask: string; show: (who: Who) => Node[]; short?: boolean };
let at = -1;
/** The answers you have opened, so going back doesn't hide them again. */
const opened = new Set<string>();

const skipped = (words: string) => h('p', { class: 'soft' }, words);
const screens = (): Screen[] => [
  ...questions().map(([id, ask]) => ({ id, ask, short: id === 'word', show: (who: Who) => [state[who].answers[id] ? h('p', { class: 'said' }, state[who].answers[id]) : skipped('Skipped this one')] })),
  {
    id: 'goals',
    ask: 'What do you want to stick to?',
    show: (who) => (state[who].goals.length ? state[who].goals.map((goal) => h('div', null, h('p', { class: 'said' }, goal.name), goal.why && h('p', { class: 'soft' }, goal.why))) : [skipped('No resolutions yet')]),
  },
];
/** The last screen, with everything on one page. */
const end = () => screens().length + 1;
const answer = (screen: Screen, who: Who, props: Record<string, unknown> = {}) => h('div', { class: `card ${who} ${screen.short ? 'short' : ''}`, ...props }, h('p', { class: 'name' }, names[who]), ...screen.show(who));

function go(to: number) {
  at = to;
  render();
  window.scrollTo(0, 0);
  document.getElementById('ask')?.focus({ preventScroll: true });
}

function cover() {
  const both = WHO.every((who) => state[who].done);
  const total = questions().length;
  const how = (who: Who) => (state[who].done ? 'Finished' : answered(who) ? `${answered(who)} of ${total} answered` : 'Not started');
  return h(
    'div',
    { class: 'cover stack' },
    // Each half fills in as that person answers.
    h('div', { class: 'whole', 'aria-hidden': 'true' }, WHO.map((who) => h('i', { class: who, style: `--full:${state[who].done ? 1 : answered(who) / total / 1.25}` }))),
    h('h1', { id: 'ask', tabindex: '-1' }, 'Our answers'),
    h('ul', null, WHO.map((who) => h('li', { class: who }, h('span', null, names[who]), h('span', { class: 'soft' }, how(who))))),
    both
      ? [h('p', { class: 'lead' }, 'You’ve both finished. Sit together and read them one question at a time.'), h('button', { type: 'button', class: 'pill strong', onclick: () => go(0) }, 'Read them together'), h('button', { type: 'button', class: 'quiet', onclick: () => go(end()) }, 'See everything on one page')]
      : [h('p', { class: 'lead' }, 'This opens when you’ve both tapped Start the year on your last question.'), h('button', { type: 'button', class: 'quiet', onclick: () => go(0) }, 'Open it now anyway')],
  );
}

function question(screen: Screen) {
  const card = (who: Who): HTMLElement => {
    const id = `${screen.id}.${who}`;
    if (opened.has(id)) return answer(screen, who);
    const hidden = h('button', { type: 'button', class: `card ${who} hidden`, 'aria-label': `Show ${names[who]}’s answer` }, h('span', null, names[who]), h('small', null, 'Tap to see'));
    hidden.addEventListener('click', () => {
      opened.add(id);
      const open = answer(screen, who, { tabindex: '-1' });
      open.classList.add('opening');
      hidden.replaceWith(open);
      open.focus({ preventScroll: true });
    });
    return hidden;
  };
  return [h('div', { class: 'pair' }, WHO.map(card))];
}

const shared = () => (state.together.length ? h('ul', null, state.together.map((name) => h('li', null, name))) : skipped('Nothing yet. Add to it from either of your Today pages.'));
function everything(all: Screen[]) {
  return [
    ...all.map((screen) => h('section', { class: 'both' }, h('h2', null, screen.ask), h('div', { class: 'pair' }, WHO.map((who) => answer(screen, who))))),
    h('section', { class: 'both' }, h('h2', null, `Together in ${year()}`), shared()),
  ];
}

function page() {
  if (state.error) return h('p', { class: 'bad', role: 'alert' }, state.error);
  if (!state.ready) return h('p', { class: 'soft' }, 'Opening your answers…');
  if (at < 0) return cover();
  const all = screens();
  const last = end();
  const screen = all[at];
  const [heading, content] = screen ? [screen.ask, question(screen)] : at < last ? [`What do you want to do together in ${year()}?`, [shared()]] : [`Your ${year()}, together`, everything(all)];
  return h(
    'div',
    { class: 'plan' },
    h('div', { class: 'bar' }, h('button', { type: 'button', onclick: () => go(at - 1) }, 'Back'), h('button', { type: 'button', onclick: () => go(-1) }, 'Close')),
    h('div', { class: 'line', role: 'img', 'aria-label': `Step ${at + 1} of ${last + 1}` }, h('b', { style: `width:${((at + 1) / (last + 1)) * 100}%` })),
    h('div', { class: 'stack' }, h('h1', { id: 'ask', tabindex: '-1' }, heading), ...content, at < last && h('div', null, h('button', { type: 'button', class: 'pill strong', onclick: () => go(at + 1) }, 'Next'))),
  );
}

let drawn = '';
function render() {
  root.className = at < 0 ? 'at-cover' : at === end() ? 'at-end' : 'at-question';
  root.replaceChildren(page());
  drawn = JSON.stringify(state);
}
export function start(el: HTMLElement, who?: [string, string]) {
  root = el;
  names = { first: who?.[0] ?? 'Green', second: who?.[1] ?? 'Pink' };
  render();
  // Notion can send the same rows again. Drawing them again would lose your place.
  watch(() => JSON.stringify(state) !== drawn && render());
}
