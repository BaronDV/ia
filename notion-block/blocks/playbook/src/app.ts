/** Playbook: Home with what's next, and a screen for each part. */
import { lateDay, nice } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { message, sheet, toast } from '../../today/src/ui';
import { book, isReading, nameOf, plain, type Module } from './book';
import { all, share, state, watch } from './data';
import { flowScreen, keepTyped, pressed } from './flow';
import { bar, finishing, learn, many, minutes, review, sitting, writeWeek } from './lesson';
import { lessonsScreen, moduleScreen } from './lessons';
import { lookScreen } from './look';
import { pageScreen, planScreen } from './plan';
import { practiceScreen } from './practice';
import { reviewScreen } from './review';
import { clearToast, wide } from './rich';
import { begun, finished, goal, jobs, left, planned, reading, reviews, weekDone, type Job } from './rules';

export type Place = { show: 'home' | 'lessons' | 'practice' | 'review' | 'plan' | 'look' } | { show: 'module' | 'page'; id: string };
let root: HTMLElement;
/** Where you are, and how far down you were in each place before it. */
let trail: { at: Place; top: number }[] = [{ at: { show: 'home' }, top: 0 }];

/** Saves in the background. What's on screen has already changed, and goes back if this fails. */
export const quietly = (save: Promise<unknown>) => void save.catch((error) => toast(message(error)));
/** Something to hide the page behind, once it moves under the bar. */
const under = () => top.classList.toggle('over', window.scrollY > 8);
function show(to = 0) {
  clearToast();
  render();
  window.scrollTo(0, to);
  under();
}
export function goTo(at: Place) {
  trail.at(-1)!.top = window.scrollY;
  trail.push({ at, top: 0 });
  show();
  root.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
}
function back() {
  if (trail.length > 1) trail.pop();
  show(trail.at(-1)!.top);
}
function home() {
  trail = [{ at: { show: 'home' }, top: 0 }];
  show();
}

/* ---------- Home ---------- */
type Card = { above: string; name: string; note: string; short: string; run: () => void };
export function cardOf(job: Job): Card {
  if (job.do === 'log') return { above: 'Sunday', name: 'Look back on your week', note: 'About ten minutes to close it', short: 'look back on your week', run: writeWeek };
  const m = job.module;
  if (job.do === 'review') return { above: `Review ${job.nth} of 3`, name: m.name, note: 'See what you still know, before you look', short: `review ${m.name}`, run: () => review(job) };
  if (job.do === 'finish') return { above: 'Everything is ticked', name: `Finish ${m.name}`, note: 'One question decides if it’s really done', short: `finish ${m.name}`, run: () => finishing(m) };
  if (job.do === 'practice') {
    const rest = left(all(), m, (s) => !s.deep && !isReading(s));
    const building = book.week.find((w) => w.name === 'Build')?.day === new Date(`${lateDay()}T12:00:00Z`).getUTCDay();
    const first = (building && rest.find((s) => s.kind === 'exercise' && s.version)) || rest[0]!;
    return { above: `Practice, ${m.name}`, name: clip(plain(nameOf(first)), 90), note: `${many(rest.length, 'thing')} to do`, short: `practice ${m.name}`, run: () => goTo({ show: 'practice' }) };
  }
  const deep = job.do === 'deeper';
  const steps = sitting(m, deep);
  return {
    above: `${deep ? 'Deeper, ' : ''}${m.name}`,
    name: clip(plain(nameOf(steps[0]!)), 90),
    note: `${many(steps.length, 'short step')}, ${minutes(steps)}`,
    short: deep ? `go deeper into ${m.name}` : `read ${clip(plain(nameOf(steps[0]!)), 48)}`,
    run: () => learn(m, deep),
  };
}
export const clip = (text: string, most: number) => (text.length > most ? `${text.slice(0, text.lastIndexOf(' ', most))}…` : text);
/** What to do next, and what comes after it. */
export function nextCard(todo: Job[], most = 3) {
  const [first, ...rest] = todo.map(cardOf);
  if (!first) return [h('div', { class: 'end' }, h('span', null, 'Nothing to do right now'), h('span', { class: 'soft' }, 'Open a lesson whenever you like.'))];
  return [
    h('button', { type: 'button', class: 'end ready', onclick: first.run }, h('span', { class: 'soft' }, first.above), h('span', { class: 'big' }, first.name), h('span', { class: 'soft' }, first.note)),
    ...(rest.length ? [h('ul', { class: 'after' }, rest.slice(0, most - 1).map((card) => h('li', null, h('button', { type: 'button', class: 'name', onclick: card.run }, `Then ${card.short}`, icon('next')))))] : []),
  ];
}
function weekBar(today: string) {
  const parts = weekDone(all(), today);
  return h(
    'section',
    { class: 'block' },
    h('div', { class: 'head' }, h('h2', null, 'This week'), h('p', { class: 'soft' }, `${parts.filter((p) => p.done).length} of ${parts.length}`)),
    h('div', { class: 'quarters' }, parts.map((p) => h('span', { class: p.done && 'on' }, h('i'), p.name, p.done && h('span', { class: 'hide' }, ', done')))),
  );
}
const homePage = h('div', { class: 'page home' });
function homeScreen() {
  const today = lateDay();
  const now = all();
  const todo = jobs(now, today);
  const due = reviews(now);
  const done = book.modules.filter((m) => finished(now, m)).length;
  const at: Module | undefined = reading(now) ?? book.modules.find((m) => !finished(now, m));
  const work = book.modules.filter((m) => begun(now, m)).reduce((sum, m) => sum + left(now, m, (s) => !s.deep && !isReading(s)).length, 0);
  const soon = due[0] && (due[0].on <= today ? `${due.filter((d) => d.on <= today).length} due` : `Next on ${nice(due[0].on)}`);
  const inPlan = planned(today)[0];
  const tiles: [name: string, says: string, to: Place, bar?: HTMLElement][] = [
    ['Lessons', `${done} of ${book.modules.length} finished`, { show: 'lessons' }, bar(share(), 1)],
    ['Practice', work ? `${work} to do` : 'Code and exercises', { show: 'practice' }],
    ['Review', soon ?? 'Quiz yourself', { show: 'review' }],
    ['Plan', inPlan ? `Now: ${inPlan.name}` : 'Goals and dates', { show: 'plan' }],
  ];
  const aim = goal(now, today);
  homePage.replaceChildren(
    h('div', null, h('p', { class: 'soft' }, nice(today, { weekday: 'long', month: 'long', day: 'numeric' })), h('h1', { tabindex: '-1' }, book.name)),
    h('section', { class: 'block upnext', 'aria-label': 'Next' }, ...nextCard(todo)),
    ...(now.rows.length ? [] : [h('section', { class: 'block known' }, h('h2', null, 'Done some of this already?'), h('p', { class: 'soft' }, 'Open a module and tick what you know. The app goes on from there.'), h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => goTo(at ? { show: 'module', id: at.id } : { show: 'lessons' }) }, 'Tick what I know')))]),
    weekBar(today),
    h('div', { class: 'tiles' }, tiles.map(([name, says, to, line]) => h('button', { type: 'button', class: 'tile', 'aria-label': `${name}: ${says}`, onclick: () => goTo(to) }, h('span', null, name), h('span', null, h('small', null, says), line)))),
    h('button', { type: 'button', class: 'invite seek', onclick: () => goTo({ show: 'look' }) }, 'Look something up', h('span', { class: 'soft' }, 'Words, ideas, code and the plan')),
    ...(aim ? [h('section', { class: 'block' }, h('p', { class: 'small soft' }, 'This week’s goal'), h('p', { class: 'why pre' }, aim))] : []),
  );
  return homePage;
}

/* ---------- The page ---------- */
const wrong = h('p', { class: 'bad', role: 'alert' });
const top = h('div', { class: 'bar' });
const page = h('main', null, top, wrong);
const SCREENS: { [K in Place['show']]: (id: string) => HTMLElement } = { home: homeScreen, lessons: lessonsScreen, module: moduleScreen, practice: practiceScreen, review: reviewScreen, plan: planScreen, page: pageScreen, look: lookScreen };

export function render() {
  const flow = flowScreen();
  if (flow) {
    if (!flow.isConnected) root.replaceChildren(h('main', null, flow));
    return;
  }
  const focused = document.activeElement as HTMLElement | null;
  const key = focused?.getAttribute('aria-label') ?? focused?.textContent;
  const at = trail.at(-1)!.at;
  const screen = SCREENS[at.show]('id' in at ? at.id : '');
  top.hidden = at.show === 'home';
  top.replaceChildren(h('button', { type: 'button', onclick: back }, 'Back'), ...(trail.length > 2 ? [h('button', { type: 'button', onclick: home }, 'Home')] : []));
  wrong.textContent = state.problem;
  page.classList.toggle('opening', state.ready.size < 2 && !state.problem);
  if (page.children[2] !== screen) page.replaceChildren(top, wrong, screen);
  if (!page.isConnected) root.replaceChildren(page);
  // Redrawing replaces the button that was just pressed, so put the focus back.
  if (key && !focused?.isConnected) [...root.querySelectorAll<HTMLElement>('button, h1')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === key)?.focus({ preventScroll: true });
}

export function start(el: HTMLElement) {
  root = el;
  render();
  watch(render);
  // Turning an iPad can change a table into cards, or back.
  wide.addEventListener('change', render);
  document.addEventListener('keydown', pressed);
  window.addEventListener('scroll', under, { passive: true });
  let shown = lateDay();
  const roll = () => {
    if (lateDay() === shown) return;
    shown = lateDay();
    if (!sheet().open) render();
  };
  setInterval(roll, 30_000);
  document.addEventListener('visibilitychange', () => (document.hidden ? keepTyped() : roll()));
}
