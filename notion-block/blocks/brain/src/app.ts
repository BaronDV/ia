/** Home: one box for what you learned, and the one thing to do next. */
import { lateDay } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { byId, message, sheet, toast } from '../../today/src/ui';
import { capture, courses, findNote, letGo, notes, state, watch } from './data';
import { findScreen, openTopic } from './find';
import { progressScreen } from './progress';
import { NOW, dueOn, goal, goalSet, logName, todo, when, type Step, type Todo } from './rules';
import { keepTyped, later, many, startExplain, startRemember, startSort, startSunday, stepScreen } from './steps';

const TABS = { home: 'Home', find: 'Find', progress: 'Progress' };
type Tab = keyof typeof TABS;
let root: HTMLElement;
let tab: Tab = 'home';

/** Saves in the background. What's on screen has already changed, and goes back if this fails. */
export const quietly = (save: Promise<unknown>) => void save.catch((error) => toast(message(error)));
export function goTo(to: Tab) {
  tab = to;
  byId('toast').hidePopover();
  render();
  window.scrollTo(0, 0);
}

/* ---------- Capture ---------- */
/** Stays in place while everything around it changes, so typing is never interrupted. */
const input = h('textarea', { id: 'learned', rows: 1, maxlength: 1500, enterkeyhint: 'done', placeholder: 'One thing, in your own words', 'aria-labelledby': 'ask-learned' });
const plus = h('button', { type: 'button', class: 'log', 'aria-label': 'Save it', hidden: true, onclick: () => save() }, icon('plus'));
const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Where it’s from' });
/** The course new notes come from. It stays chosen, because one class gives more than one note. */
let course = '';
input.addEventListener('input', () => follow());
input.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  save();
});
function follow() {
  plus.hidden = !input.value.trim();
  const now = courses().filter((c) => c.status === NOW);
  chips.hidden = !now.length || (plus.hidden && !course);
  chips.replaceChildren(
    ...now.map((c) => h('button', { type: 'button', 'aria-pressed': String(c.id === course), 'aria-label': `From ${c.name}`, onclick: () => ((course = c.id === course ? '' : c.id), render()) }, c.name)),
  );
}
function save() {
  const name = input.value.trim().replace(/\s*\n\s*/g, ' ');
  if (!name) return;
  input.value = '';
  const from = courses().find((c) => c.id === course);
  capture(name, from)
    .then((id) => {
      const note = findNote(id);
      if (note) toast(from ? `Saved to ${from.name}` : 'Saved', 'Undo', () => quietly(letGo(note)));
    })
    .catch((error) => {
      // Give the words back, unless the next thing is already being typed.
      if (!input.value) input.value = name;
      follow();
      toast(message(error));
    });
  follow();
}

/* ---------- Next ---------- */
const DO: Record<Step, { name: (count: number) => string; note: string; run: () => void }> = {
  sunday: { name: () => 'Look back on your week', note: 'About ten minutes to close it', run: startSunday },
  remember: { name: (count) => `Remember ${many(count, 'idea')}`, note: 'See if you still know it before you look', run: startRemember },
  sort: { name: (count) => `Sort ${many(count, 'note')}`, note: 'Tap what it is and what it’s about', run: () => startSort() },
  explain: { name: () => 'Explain one idea', note: 'Put something from class in your own words', run: () => startExplain() },
};
function nextCard([first, ...rest]: Todo[], today: string) {
  if (!first) {
    const soon = notes().map(dueOn).filter((day) => day > today).sort()[0];
    return [h('div', { class: 'end' }, h('span', null, 'You’re all caught up'), h('span', { class: 'soft' }, soon ? `The next idea comes back ${when(soon, today)}` : 'Write down one thing you learn today'))];
  }
  const { name, note, run } = DO[first.step];
  const parts = [
    h('button', { type: 'button', class: 'end ready', onclick: run }, h('span', null, name(first.count)), h('span', { class: 'soft' }, note)),
    rest.length > 0 &&
      h(
        'ul',
        { class: 'after' },
        rest.map((t) => h('li', null, h('button', { type: 'button', class: 'name', onclick: DO[t.step].run }, `Then ${DO[t.step].name(t.count).replace(/^./, (c) => c.toLowerCase())}`, icon('next')))),
      ),
  ];
  return parts.filter((part) => part !== false);
}

/* ---------- The page ---------- */
const nav = h('nav', { 'aria-label': 'Second Brain' });
const wrong = h('p', { class: 'bad', role: 'alert' });
const nextPart = h('section', { class: 'block', 'aria-label': 'Next' });
const goalPart = h('section', { class: 'block' });
const weekPart = h('div', null);
const home = h(
  'div',
  { class: 'page' },
  h('div', { class: 'capture' }, h('h1', { id: 'ask-learned' }, 'What did you learn?'), h('div', { class: 'write' }, input, plus), chips),
  nextPart,
  goalPart,
  weekPart,
);
const page = h('main', null, nav, wrong);

function drawHome() {
  const today = lateDay();
  follow();
  const all = todo(notes(), today, later);
  nextPart.replaceChildren(...nextCard(all, today));
  // Once the week is closed, the new goal is the one to see.
  const set = goalSet(notes(), today);
  const aim = set || goal(notes(), today);
  goalPart.hidden = !aim;
  goalPart.replaceChildren(h('p', { class: 'small soft' }, set ? 'Next week’s goal' : 'This week’s goal'), h('p', { class: 'why' }, aim));
  const closed = later.has(logName(today)) || all.some((t) => t.step === 'sunday');
  weekPart.replaceChildren(...(closed ? [] : [h('button', { type: 'button', class: 'quiet', onclick: startSunday }, 'Look back on the week now')]));
}

export function render() {
  const focused = document.activeElement as HTMLElement | null;
  const key = focused?.getAttribute('aria-label') ?? focused?.textContent;
  const steps = stepScreen();
  if (steps) {
    if (!steps.isConnected) root.replaceChildren(h('main', null, steps));
    return;
  }
  const screen = tab === 'home' ? home : tab === 'find' ? findScreen() : progressScreen();
  if (tab === 'home') drawHome();
  nav.replaceChildren(...(Object.keys(TABS) as Tab[]).map((t) => h('button', { type: 'button', 'aria-current': t === tab && 'page', onclick: () => (t === 'find' && openTopic(null), goTo(t)) }, TABS[t])));
  wrong.textContent = state.problem;
  page.classList.toggle('opening', state.ready.size < 3 && !state.problem);
  if (page.children[2] !== screen) page.replaceChildren(nav, wrong, screen);
  if (!page.isConnected) root.replaceChildren(page);
  // Redrawing replaces the button that was just pressed, so put the focus back.
  if (key && !focused?.isConnected) [...root.querySelectorAll<HTMLElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === key)?.focus({ preventScroll: true });
}

export function start(el: HTMLElement) {
  root = el;
  render();
  watch(render);
  let shown = lateDay();
  const roll = () => {
    if (lateDay() === shown) return;
    shown = lateDay();
    if (!sheet().open) render();
  };
  setInterval(roll, 30_000);
  document.addEventListener('visibilitychange', () => (document.hidden ? keepTyped() : roll()));
}
