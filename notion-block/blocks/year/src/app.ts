/** One person's year on one page: this week's steps, what to log, and how every goal is going. */
import { isHabit, isMoney, show } from '../../today/src/calc';
import { add, monday, nice, today } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { close, openSheet, sheet, toast, valid } from '../../today/src/ui';
import { amountBox } from '../../money/src/add';
import { problem } from '../../money/src/rows';
import { startCheckIn, startSetup } from './checkin';
import { PAGES, closed, connected, findPages, focus, goals, items, logNow, logOf, opening, relog, steps, trips, unlog, visit, watch, who, word, world } from './data';
import { onDraw, keepTyped, screen } from './flow';
import { countsOf, entriesOf, nextStep, progress, running, stepsOf, thisWeek, toClose, weekNumber, without, type Goal, type Step, type World } from './goals';
import { celebrate, milestoneList, nextMilestone } from './milestones';
import { ahead, countdown, milestoneName, reached, starts, tripWork } from './plans';
import { quietly, stepSheet, tickMark, tickStep, whenDue } from './steps';
import { itemRow, tripList, tripPage } from './trips';

let root: HTMLElement;
let names: string[] = [];
/** The first visit starts with the goals, once. */
let greeted = false;
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/* ---------- The top ---------- */
function top(w: World) {
  const mine = word();
  const now = thisWeek(goals(), steps(), w.today).length + tripWork(items(), trips(), who.me, w.today).length;
  const trip = ahead(trips()).find((t) => starts(t));
  return h(
    'header',
    null,
    h('p', { class: 'soft' }, `${nice(w.today, { weekday: 'long', month: 'long', day: 'numeric' })} · Week ${weekNumber(w.today)}`),
    h('h1', null, mine || `Your ${w.today.slice(0, 4)}`),
    h('p', { class: 'needs', role: 'status' }, now ? `${many(now, 'small step')} this week.` : 'Nothing planned this week yet.'),
    trip && countdown(trip, w.today) && h('button', { type: 'button', class: 'up', 'aria-label': `Next up: ${trip.name}`, onclick: () => visitTrip(trip.id) }, h('small', null, 'Next up'), h('b', null, trip.name), h('span', { class: 'soft' }, countdown(trip, w.today))),
    focus() && h('div', { class: 'aim' }, h('p', { class: 'small soft' }, 'What matters most this week'), h('p', { class: 'why pre' }, focus())),
  );
}
const card = (name: string, note: string, run: () => void, dark = false) => h('button', { type: 'button', class: `end${dark ? ' ready' : ''}`, onclick: run }, h('span', null, name), h('span', { class: 'soft' }, note));
function cards(w: World) {
  const mon = toClose(w.today, closed);
  const bare = without(goals(), steps(), w.today).length;
  const [won] = reached(running(goals(), w.today), w);
  return [
    won && card(`You reached ${milestoneName(won.goal, won.mark.at)}!`, `${won.goal.name}. Time for your reward`, () => celebrate(won), true),
    mon && card(mon === monday(w.today) ? 'Look back on your week' : 'Time for your Sunday check-in', 'About ten minutes, together', () => startCheckIn(mon), true),
    !mon && bare > 0 && steps().length > 0 && card(`Give ${many(bare, 'goal')} a next step`, 'One small thing for each', () => openFirst(), !won),
    !steps().length && card('Start with your goals', 'One small first step for each', startSetup, true),
  ];
}
/** The goals without a step, one by one. */
function openFirst() {
  const [goal] = without(goals(), steps(), today());
  if (goal) stepSheet(goal, null);
}

/* ---------- This week ---------- */
function stepRow(step: Step, goal: Goal | undefined, small: string) {
  const day = step.done ? (step.doneOn ? nice(step.doneOn) : '') : whenDue(step.due);
  return h(
    'li',
    { class: `task${step.done ? ' over' : ''}` },
    tickMark(step.id, step.name, step.done, () => tickStep(goal, step)),
    h('button', { type: 'button', class: 'name', 'aria-label': `Change ${step.name}`, onclick: () => goal && stepSheet(goal, step) }, h('span', null, step.name), h('small', { class: 'soft' }, [small, day].filter(Boolean).join(' · '))),
  );
}
function week(w: World) {
  const mine = thisWeek(goals(), steps(), w.today);
  const travel = tripWork(items(), trips(), who.me, w.today);
  // Ticked today stays in view, so it's easy to take back.
  const done = steps().filter((s) => s.done && s.doneOn === w.today && s.kind !== 'Milestone');
  return h(
    'section',
    { class: 'block' },
    h('h2', null, 'This week'),
    mine.length + travel.length + done.length ? h('ul', null, mine.map(({ goal, step }) => stepRow(step, goal, goal.name)), travel.map(({ item, trip }) => itemRow(item, trip, [trip.name, whenDue(item.due)])), done.map((s) => stepRow(s, goals().find((g) => g.id === s.goal), goals().find((g) => g.id === s.goal)?.name ?? ''))) : h('p', { class: 'soft' }, 'No steps yet. Tap a goal to add one.'),
  );
}

/* ---------- Logging ---------- */
function amountSheet(goal: Goal) {
  const amount = amountBox('log', 'How much?', null);
  const act = openSheet(
    goal.name,
    {
      label: 'Save',
      run() {
        amount.check();
        if (!valid(amount.input)) return;
        close();
        saved(goal, amount.value! / 100);
      },
    },
    h('p', { class: 'soft' }, 'For money you put away outside your expenses app.'),
    amount.el,
  );
  amount.input.addEventListener('keydown', (e) => e.key === 'Enter' && act?.click());
  amount.input.focus({ preventScroll: true });
}
function saved(goal: Goal, amount: number | null) {
  const made = logNow(goal, amount);
  quietly(made);
  toast(amount && !isHabit(goal) ? `${goal.name}: +${show(goal, amount)}` : `${goal.name}: logged`, 'Undo', () => quietly(made.then(unlog)));
}
/** What can be logged by hand. Trips, steps and ticked savings fill themselves in. */
const byHand = (g: Goal, w: World) => countsOf(g, w.savingNames).from === 'log';
function logging(w: World) {
  const all = running(goals(), w.today).filter((g) => byHand(g, w) && g.start <= w.today);
  if (!all.length) return null;
  return h(
    'section',
    { class: 'block' },
    h('h2', null, 'Log today'),
    h(
      'div',
      { class: 'chips logs' },
      all.map((g) => {
        const done = isHabit(g) && logOf(g.id).find((e) => e.day === w.today);
        const press = () => (done ? quietly(unlog(done.id)) : isMoney(g) ? amountSheet(g) : saved(g, isHabit(g) ? null : 1));
        return h('button', { type: 'button', 'aria-pressed': isHabit(g) ? String(!!done) : null, 'aria-label': isHabit(g) ? `${g.name}: done today` : `${g.name}: ${isMoney(g) ? 'add an amount' : 'add 1'}`, onclick: press }, icon(done ? 'tick' : 'plus'), g.name);
      }),
    ),
  );
}

/* ---------- Goals ---------- */
/** Monday to Sunday, with the days you did it filled in. In its own window, a tap fills in a day you forgot. */
function sevenDays(goal: Goal, w: World, tap: boolean) {
  const mon = monday(w.today);
  const done = new Set(entriesOf(goal, w).map((e) => e.day));
  return h(
    'div',
    { class: `seven${tap ? ' tap' : ''}`, ...(!tap && { 'aria-hidden': 'true' }) },
    Array.from({ length: 7 }, (_, i) => {
      const day = add(mon, i);
      const on = done.has(day);
      const inside = [h('small', null, nice(day, { weekday: 'narrow' })), h('i', null, on && icon('tick'))];
      const look = `${on ? 'on' : ''}${day === w.today ? ' now' : ''}`;
      if (!tap) return h('span', { class: look }, inside);
      const entry = logOf(goal.id).find((e) => e.day === day);
      return h('button', { type: 'button', class: look, disabled: day > w.today || day < goal.start, 'aria-pressed': String(on), 'aria-label': nice(day, { weekday: 'long' }), onclick: () => quietly(entry ? unlog(entry.id) : logNow(goal, null, day)) }, inside);
    }),
  );
}
const bar = (share: number, label: string) => h('div', { class: 'line', role: 'img', 'aria-label': label }, h('b', { style: `width:${Math.min(1, share) * 100}%` }));
function goalSheet(goal: Goal) {
  const w = world();
  const p = progress(goal, w);
  const c = countsOf(goal, w.savingNames);
  const all = stepsOf(steps(), goal.id);
  const log = logOf(goal.id).slice(0, 5);
  const again = (run: () => void) => () => (run(), close());
  openSheet(
    goal.name,
    null,
    h('div', { class: 'says' }, h('p', null, p.says), p.status && h('p', { class: 'soft' }, p.status), isHabit(goal) ? sevenDays(goal, w, true) : bar(p.share, p.says)),
    c.joint && h('p', { class: 'soft' }, `You and ${who.other || 'the other one'} fill this one together.`),
    goal.why && h('p', { class: 'why quote' }, goal.why),
    h('section', { class: 'block' }, h('h3', null, 'Steps'), all.length > 0 && h('ul', null, all.map((s) => stepRow(s, goal, ''))), h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => stepSheet(goal, null) }, 'Add a step'))),
    milestoneList(goal),
    !isHabit(goal) && log.length > 0 &&
      h(
        'section',
        { class: 'block' },
        h('h3', null, 'Logged here'),
        h(
          'ul',
          null,
          log.map((e) =>
            h('li', null, h('span', null, nice(e.day, { weekday: 'short', month: 'short', day: 'numeric' }), !isHabit(goal) && h('small', { class: 'soft' }, ` ${show(goal, e.amount ?? 1)}`)), h('button', { type: 'button', class: 'quiet', 'aria-label': `Remove ${nice(e.day)}`, onclick: again(() => (quietly(unlog(e.id)), toast('Removed', 'Undo', () => quietly(relog(e.id, goal.id))))) }, 'Remove')),
          ),
        ),
      ),
  );
  shown = goal.id;
}
/** The goal whose sheet is open, so it can follow along. */
let shown = '';
function goalList(w: World) {
  const all = running(goals(), w.today);
  return h(
    'section',
    { class: 'block goals' },
    h('h2', null, 'Your goals'),
    !all.length && h('p', { class: 'soft' }, 'No goals yet. Add them in Today.'),
    h(
      'ul',
      null,
      all.map((g) => {
        const p = progress(g, w);
        const step = nextStep(steps(), g.id);
        return h(
          'li',
          { class: g.area },
          h(
            'button',
            { type: 'button', class: 'name', 'aria-label': `${g.name}, ${p.says}`, onclick: () => goalSheet(g) },
            h('span', { class: 'of' }, h('span', null, g.name), h('span', { class: 'soft' }, p.says)),
            isHabit(g) ? sevenDays(g, w, false) : bar(p.share, p.says),
            p.behind && g.why ? h('span', { class: 'why' }, g.why) : null,
            h('small', { class: 'soft' }, step ? `Next: ${step.name}` : 'Needs a next step'),
          ),
        );
      }),
    ),
  );
}

/* ---------- The rest of the planner ---------- */
function elsewhere() {
  const all = PAGES.filter(([key, , whose]) => connected.has(key) && (!whose || root.className === whose));
  if (!all.length) return null;
  return h('section', { class: 'block' }, h('h2', null, 'Open'), h('div', { class: 'chips' }, all.map(([key, name]) => h('button', { type: 'button', onclick: () => quietly(visit(key)) }, name))));
}

/* ---------- The page ---------- */
/** The trip on screen, instead of the home page. */
let trip = '';
function visitTrip(id: string) {
  trip = id;
  render();
  window.scrollTo(0, 0);
}
function page() {
  const wrong = problem();
  if (wrong) return h('main', null, h('p', { class: 'bad', role: 'alert' }, wrong));
  if (opening()) return h('main', null, h('p', { class: 'soft' }, 'Opening your year…'));
  if (!greeted) {
    greeted = true;
    if (!steps().length && goals().length) startSetup();
  }
  const asked = screen();
  if (asked) return h('main', { class: 'planning' }, asked);
  const going = trips().find((t) => t.id === trip);
  if (going) return tripPage(going, () => visitTrip(''));
  const w = world();
  return h('main', { class: 'year' }, top(w), h('div', { class: 'half' }, h('div', { class: 'cards' }, cards(w).filter((el): el is HTMLButtonElement => !!el)), week(w), logging(w), nextMilestone(), elsewhere()), h('div', { class: 'half' }, goalList(w), tripList(visitTrip)));
}
export function render() {
  const asked = !opening() && screen();
  if (asked && asked.isConnected) return;
  const focused = document.activeElement as HTMLElement | null;
  const label = focused?.getAttribute('aria-label') ?? focused?.textContent;
  root.className = names[1] && names[1] === who.me ? 'second' : 'first';
  root.replaceChildren(page());
  const goal = shown && sheet().open && document.getElementById('sheet-title') && goals().find((g) => g.id === shown);
  // An open goal follows what happens to its steps. A form on top of it is left alone.
  if (goal && !sheet().querySelector('input, textarea') && sheet().querySelector('.says')) goalSheet(goal);
  if (label && !focused?.isConnected) [...root.querySelectorAll<HTMLElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === label)?.focus({ preventScroll: true });
}
export function start(el: HTMLElement, people: string[] = []) {
  root = el;
  names = people;
  onDraw(render);
  watch(render);
  render();
  findPages().catch(console.warn);
  let day = today();
  const roll = () => {
    if (day === today()) return;
    day = today();
    if (!sheet().open) render();
  };
  setInterval(roll, 30_000);
  document.addEventListener('visibilitychange', () => (document.hidden ? keepTyped() : roll()));
}
