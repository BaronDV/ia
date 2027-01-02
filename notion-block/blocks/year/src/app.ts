/** One person's year, one thing at a time: this week, the goals, and the trips. */
import { isHabit, isMoney, show } from '../../today/src/calc';
import { add, monday, nice, today } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { close, openSheet, sheet, toast, valid } from '../../today/src/ui';
import { amountBox } from '../../money/src/add';
import { problem } from '../../money/src/rows';
import { changeSavings, startCheckIn, startSetup } from './checkin';
import { closed, focus, goals, items, logNow, logOf, opening, relog, steps, trips, unlog, watch, who, word, world } from './data';
import { onDraw, keepTyped, screen } from './flow';
import { countsOf, entriesOf, nextStep, progress, running, stepsOf, thisWeek, toClose, type Goal, type Step, type World } from './goals';
import { celebrate, milestoneList, nextMilestone } from './milestones';
import { milestoneName, reached, tripWork } from './plans';
import { quietly, stepSheet, tickMark, tickStep, whenDue } from './steps';
import { itemRow, tripList, tripPage } from './trips';

let root: HTMLElement;
let names: string[] = [];
/** The first visit starts with the goals, once. */
let greeted = false;
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/* ---------- The one thing that waits for you ---------- */
const card = (name: string, note: string, run: () => void) => h('button', { type: 'button', class: 'end ready', onclick: run }, h('span', null, name), h('span', { class: 'soft' }, note));
function waiting(w: World) {
  const mon = toClose(w.today, closed);
  const [won] = reached(running(goals(), w.today), w);
  if (won) return card(`You reached ${milestoneName(won.goal, won.mark.at)}!`, `${won.goal.name}. Time for your reward`, () => celebrate(won));
  if (!steps().length) return goals().length ? card('Pick a goal to start with', 'One small step is enough', startSetup) : null;
  return mon ? card(mon === monday(w.today) ? 'Look back on your week' : 'Time for your Sunday check-in', 'A few minutes, together', () => startCheckIn(mon)) : null;
}

/* ---------- This week ---------- */
/** More than this at once is too much. The others are one tap away. */
const FIRST = 3;
let everything = false;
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
  const open = [
    ...thisWeek(goals(), steps(), w.today).map(({ goal, step }) => stepRow(step, goal, goal.name)),
    ...tripWork(items(), trips(), who.me, w.today).map(({ item, trip }) => itemRow(item, trip, [trip.name, whenDue(item.due)])),
  ];
  // Ticked today stays in view, so it's easy to take back.
  const done = steps().filter((s) => s.done && s.doneOn === w.today && s.kind !== 'Milestone').map((s) => [s, goals().find((g) => g.id === s.goal)] as const);
  const more = open.length - FIRST;
  const says = !goals().length ? 'No goals yet. Add them in Today.' : open.length ? (more > 0 && !everything ? 'Here are the first three.' : `${many(open.length, 'small step')} this week.`) : steps().length ? 'Nothing left for this week.' : 'Nothing planned yet.';
  return {
    side: [
      h('header', null, h('p', { class: 'soft' }, nice(w.today, { weekday: 'long', month: 'long', day: 'numeric' })), h('h1', null, word() || `Your ${w.today.slice(0, 4)}`), h('p', { class: 'needs', role: 'status' }, says), focus() && h('div', { class: 'aim' }, h('p', { class: 'small soft' }, 'What matters most this week'), h('p', { class: 'why pre' }, focus()))),
      waiting(w),
    ],
    rest: [
      open.length + done.length > 0 &&
        h(
          'section',
          { class: 'block', 'aria-label': 'This week' },
          h('ul', null, everything ? open : open.slice(0, FIRST), done.map(([s, g]) => stepRow(s, g, g?.name ?? ''))),
          more > 0 && h('div', null, h('button', { type: 'button', class: 'quiet', onclick: () => ((everything = !everything), render()) }, everything ? 'Show less' : `Show ${more} more`)),
        ),
      logging(w),
    ],
  };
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
    h('h2', { class: 'label' }, 'Log today'),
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
    isMoney(goal) && h('div', null, h('button', { type: 'button', class: 'quiet', onclick: again(() => changeSavings(goal)) }, 'Which savings count?')),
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
    { class: 'block goals', 'aria-label': 'Goals' },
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
            step && h('small', { class: 'soft' }, `Next: ${step.name}`),
          ),
        );
      }),
    ),
  );
}

/* ---------- The page ---------- */
const TABS = ['Week', 'Goals', 'Trips'] as const;
let tab: (typeof TABS)[number] = 'Week';
/** The trip on screen, instead of a tab. */
let trip = '';
function go(to: typeof tab, id = '') {
  tab = to;
  trip = id;
  everything = false;
  render();
  window.scrollTo(0, 0);
}
const visitTrip = (id: string) => go('Trips', id);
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
  const heading = h('header', null, h('h1', null, tab));
  const { side, rest } = tab === 'Week' ? week(w) : tab === 'Goals' ? { side: [heading, nextMilestone()], rest: [goalList(w)] } : { side: [heading], rest: [tripList(visitTrip)] };
  return h('main', { class: 'year' }, h('nav', { 'aria-label': 'Screens' }, TABS.map((name) => h('button', { type: 'button', 'aria-current': name === tab && 'page', onclick: () => go(name) }, name))), h('div', { class: 'half' }, ...side), h('div', { class: 'half' }, ...rest));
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
  let day = today();
  const roll = () => {
    if (day === today()) return;
    day = today();
    if (!sheet().open) render();
  };
  setInterval(roll, 30_000);
  document.addEventListener('visibilitychange', () => (document.hidden ? keepTyped() : roll()));
}
