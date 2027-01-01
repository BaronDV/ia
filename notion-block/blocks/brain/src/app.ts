/** Second Brain: Home with five parts, and one screen for each. */
import { add, lateDay, monday, nice } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { byId, message, sheet, toast } from '../../today/src/ui';
import { aiScreen } from './ask';
import { courses, notes, state, watch } from './data';
import { notesScreen, showAll } from './find';
import { LIMIT, canHelp, creditsUsed, watchHelper } from './helper';
import { noteScreen } from './note';
import { progressScreen } from './progress';
import { LOG, dueOn, goal, goalSet, live, logName, series, todo, unsorted, week, when, type Step, type Todo } from './rules';
import { keepTyped, later, many, startExplain, startRemember, startSort, startSunday, stepScreen } from './steps';
import { drafts, saveButton, sendAll, writeScreen } from './write';

const PARTS = { write: 'Write', notes: 'Notes', review: 'Review', ask: 'Ask', progress: 'Progress' };
type Part = keyof typeof PARTS;
let root: HTMLElement;
let part: Part | 'home' = 'home';
/** Notes opened one from another, and how far down you were before each. */
let trail: { note: string; top: number }[] = [];

/** Saves in the background. What's on screen has already changed, and goes back if this fails. */
export const quietly = (save: Promise<unknown>) => void save.catch((error) => toast(message(error)));
function show(top = 0) {
  byId('toast').hidePopover();
  render();
  window.scrollTo(0, top);
}
export function goTo(to: Part | 'home') {
  part = to;
  trail = [];
  show();
}
export function readNote(id: string) {
  trail.push({ note: id, top: window.scrollY });
  show();
}
export function back() {
  const last = trail.pop();
  if (!last) return part === 'notes' && showAll() ? show() : goTo('home');
  show(last.top);
}

/* ---------- Home ---------- */
function weekBar(today: string) {
  const all = week(notes(), today);
  const done = all.filter((t) => t.done).length;
  return h(
    'section',
    { class: 'block' },
    h('div', { class: 'head' }, h('h2', null, 'This week'), h('p', { class: 'soft' }, `${done} of ${all.length}`)),
    h('div', { class: 'quarters' }, all.map((t) => h('span', { class: t.done && 'on' }, h('i'), t.name, t.done && h('span', { class: 'hide' }, ', done')))),
  );
}
const home = h('div', { class: 'page home' });
function homeScreen() {
  const today = lateDay();
  const mine = live(notes());
  const jobs = todo(notes(), today, later);
  const writing = drafts();
  const sort = unsorted(notes()).length;
  const line = series(courses())[0];
  const used = creditsUsed();
  const first: Part = writing ? 'write' : jobs.length ? 'review' : 'write';
  const bar = (share: number) => h('span', { class: 'line', 'aria-hidden': 'true' }, h('b', { style: `width:${Math.min(100, share * 100)}%` }));
  const says: Record<Part, [string, HTMLElement?]> = {
    write: [writing ? many(writing, 'draft') : 'A note, or one line'],
    notes: [`${many(mine.filter((n) => n.type !== LOG).length, 'note')}${sort ? `, ${sort} to sort` : ''}`],
    review: [jobs[0] ? DO[jobs[0].step].short(jobs[0].count) : 'All caught up'],
    ask: canHelp ? [`${used} of ${LIMIT} credits used`, bar(used / LIMIT)] : ['Not connected yet'],
    progress: line ? [`${line.type} ${line.begun} of ${line.all.length}`, bar(line.done / line.all.length)] : ['Courses and topics'],
  };
  const aim = goalSet(notes(), today) || goal(notes(), today);
  home.replaceChildren(
    h('div', null, h('p', { class: 'soft' }, nice(today, { weekday: 'long', month: 'long', day: 'numeric' })), h('h1', null, 'Second Brain')),
    ...(mine.length ? [weekBar(today)] : []),
    h(
      'div',
      { class: 'tiles' },
      (Object.keys(PARTS) as Part[]).map((p) =>
        h('button', { type: 'button', class: `tile ${p === first ? 'ready' : ''}`, 'aria-label': `${PARTS[p]}: ${says[p][0]}`, onclick: () => goTo(p) }, h('span', null, PARTS[p]), h('span', null, h('small', null, says[p][0]), says[p][1])),
      ),
    ),
    ...(aim ? [h('section', { class: 'block' }, h('p', { class: 'small soft' }, goalSet(notes(), today) ? 'Next week’s goal' : 'This week’s goal'), h('p', { class: 'why pre' }, aim))] : []),
  );
  return home;
}

/* ---------- Review ---------- */
const DO: Record<Step, { name: (count: number) => string; short: (count: number) => string; note: string; run: () => void }> = {
  sunday: { name: () => 'Look back on your week', short: () => 'Look back on your week', note: 'About ten minutes to close it', run: startSunday },
  remember: { name: (count) => `Remember ${many(count, 'idea')}`, short: (count) => `${many(count, 'card')} due`, note: 'See if you still know it before you look', run: startRemember },
  sort: { name: (count) => `Sort ${many(count, 'note')}`, short: (count) => `${many(count, 'note')} to sort`, note: 'Tap what it is and what it’s about', run: () => startSort() },
  explain: { name: () => 'Explain one idea', short: () => 'One idea to explain', note: 'Put something from class in your own words', run: () => startExplain() },
};
function nextCard([first, ...rest]: Todo[], today: string) {
  if (!first) {
    // Written later today counts for tomorrow, and the ones put off just now come back next time.
    const day = notes().map(dueOn).filter((d) => d > today).sort()[0];
    const back = [later.size > 0 && 'Some ideas wait for next time.', day && `The next idea comes back ${when(day, today)}.`].filter(Boolean).join(' ');
    return [h('div', { class: 'end' }, h('span', null, 'You’re all caught up'), h('span', { class: 'soft' }, back || 'Write down one thing you learn today.'))];
  }
  return [
    h('button', { type: 'button', class: 'end ready', onclick: DO[first.step].run }, h('span', null, DO[first.step].name(first.count)), h('span', { class: 'soft' }, DO[first.step].note)),
    ...(rest.length
      ? [h('ul', { class: 'after' }, rest.map((t) => h('li', null, h('button', { type: 'button', class: 'name', onclick: DO[t.step].run }, `Then ${DO[t.step].name(t.count).replace(/^./, (c) => c.toLowerCase())}`, icon('next')))))]
      : []),
  ];
}
const review = h('div', { class: 'page' });
function reviewScreen() {
  const today = lateDay();
  const all = todo(notes(), today, later);
  const closed = later.has(logName(today)) || !!goalSet(notes(), today) || all.some((t) => t.step === 'sunday');
  review.replaceChildren(
    h('div', null, h('h1', null, 'Review'), h('p', { class: 'soft' }, `Week of ${nice(monday(today))} to ${nice(add(monday(today), 6))}`)),
    h('section', { class: 'block', 'aria-label': 'Next' }, ...nextCard(all, today)),
    ...(closed ? [] : [h('div', null, h('button', { type: 'button', class: 'quiet', onclick: startSunday }, 'Look back on the week now'))]),
  );
  return review;
}

/* ---------- The page ---------- */
const wrong = h('p', { class: 'bad', role: 'alert' });
const top = h('div', { class: 'bar' });
const page = h('main', null, top, wrong);
const SCREENS: Record<Part | 'home', () => HTMLElement> = { home: homeScreen, write: writeScreen, notes: notesScreen, review: reviewScreen, ask: aiScreen, progress: progressScreen };

export function render() {
  const focused = document.activeElement as HTMLElement | null;
  const key = focused?.getAttribute('aria-label') ?? focused?.textContent;
  const steps = stepScreen();
  if (steps) {
    if (!steps.isConnected) root.replaceChildren(h('main', null, steps));
    return;
  }
  const note = trail.at(-1)?.note;
  const screen = (note && noteScreen(note)) || SCREENS[part]();
  const home = part === 'home' && !note;
  top.hidden = home;
  top.classList.toggle('reading', !!note);
  top.classList.toggle('writes', part === 'write' && !note);
  top.replaceChildren(h('button', { type: 'button', onclick: back }, note || (part === 'notes' && showAll(true)) ? 'Back' : 'Home'), ...(part === 'write' && !note ? [saveButton] : []));
  wrong.textContent = state.problem;
  page.classList.toggle('opening', state.ready.size < 3 && !state.problem);
  if (page.children[2] !== screen) page.replaceChildren(top, wrong, screen);
  if (!page.isConnected) root.replaceChildren(page);
  // Redrawing replaces the button that was just pressed, so put the focus back.
  if (key && !focused?.isConnected) [...root.querySelectorAll<HTMLElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === key)?.focus({ preventScroll: true });
}

export function start(el: HTMLElement) {
  root = el;
  render();
  watch(render);
  watchHelper(render);
  sendAll();
  let shown = lateDay();
  const roll = () => {
    if (lateDay() === shown) return;
    shown = lateDay();
    if (!sheet().open) render();
  };
  setInterval(roll, 30_000);
  document.addEventListener('visibilitychange', () => (document.hidden ? keepTyped() : roll()));
}
