/** One goal: how it goes, logging it, and its own window. */
import { isHabit, isMoney, show } from '../../today/src/calc';
import { add, monday, nice } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { close, openSheet, sheet, toast, valid } from '../../today/src/ui';
import { amountBox } from '../../money/src/add';
import { categoryOf, gentle, saysOf, type Known } from './categories';
import { changeSavings } from './checkin';
import { goals, known, logNow, logOf, relog, steps, unlog, who } from './data';
import { countsOf, entriesOf, nextStep, progress, stepsOf, type Goal, type Step, type World } from './goals';
import { quietly, stepSheet, tickMark, tickStep, whenDue } from './steps';

export function stepRow(step: Step, goal: Goal | undefined, small: string) {
  const day = step.done ? (step.doneOn ? nice(step.doneOn) : '') : whenDue(step.due);
  return h(
    'li',
    { class: `task${step.done ? ' over' : ''}` },
    tickMark(step.id, step.name, step.done, () => tickStep(step)),
    h('button', { type: 'button', class: 'name', 'aria-label': `Change ${step.name}`, onclick: () => goal && stepSheet(goal, step) }, h('span', null, step.name), h('small', { class: 'soft' }, [small, day].filter(Boolean).join(' · '))),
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
export function saved(goal: Goal, amount: number | null, words = '') {
  const made = logNow(goal, amount);
  quietly(made);
  toast(words || (amount && !isHabit(goal) ? `${goal.name}: +${show(goal, amount)}` : `${goal.name}: logged`), 'Undo', () => quietly(made.then(unlog)));
}
/** "Add a book" when that says enough, and the goal's name when there are more. */
const label = (g: Goal, alone: boolean) => (!alone ? g.name : isMoney(g) ? 'Add an amount' : isHabit(g) ? 'I did it today' : /^[a-z]+s$/i.test(g.unit) ? `Add a ${g.unit.slice(0, -1).toLowerCase()}` : 'Add one');
/** What can be logged by hand. Trips, steps and ticked savings fill themselves in. */
const byHand = (g: Goal, w: World) => countsOf(g, w.savingNames).from === 'log' && g.start <= w.today;
export function logging(all: Goal[], w: World) {
  const mine = all.filter((g) => byHand(g, w));
  if (!mine.length) return null;
  return h(
    'div',
    { class: 'chips logs' },
    mine.map((g) => {
      const done = isHabit(g) && logOf(g.id).find((e) => e.day === w.today);
      const press = () => (done ? quietly(unlog(done.id)) : isMoney(g) ? amountSheet(g) : saved(g, isHabit(g) ? null : 1));
      return h('button', { type: 'button', 'aria-pressed': isHabit(g) ? String(!!done) : null, 'aria-label': isHabit(g) ? `${g.name}: done today` : `${g.name}: ${isMoney(g) ? 'add an amount' : 'add 1'}`, onclick: press }, icon(done ? 'tick' : 'plus'), label(g, mine.length === 1));
    }),
  );
}

/* ---------- How it goes ---------- */
/** Monday to Sunday, with the days you did it filled in. In its own window, a tap fills in a day you forgot. */
export function sevenDays(goal: Goal, w: World, tap: boolean) {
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
const bar = (share: number, words: string) => h('div', { class: 'line', role: 'img', 'aria-label': words }, h('b', { style: `width:${Math.min(1, share) * 100}%` }));

/** The goal whose window is open, so it can follow along. */
let shown = '';
export const follow = () => {
  const goal = shown && sheet().open && goals().find((g) => g.id === shown);
  // A form on top of it is left alone.
  if (goal && !sheet().querySelector('input, textarea') && sheet().querySelector('.says')) goalSheet(goal);
};
function goalSheet(goal: Goal) {
  const k = known();
  const p = progress(goal, k.w);
  const all = stepsOf(steps(), goal.id);
  const log = logOf(goal.id).slice(0, 5);
  const calm = categoryOf(goal) === 'gym' && gentle(k);
  const again = (run: () => void) => () => (run(), close());
  openSheet(
    goal.name,
    null,
    h('div', { class: 'says' }, h('p', null, saysOf(goal, k)), p.status && !calm && h('p', { class: 'soft' }, p.status), isHabit(goal) ? sevenDays(goal, k.w, true) : bar(p.share, p.says)),
    countsOf(goal, k.w.savingNames).joint && h('p', { class: 'soft' }, `You and ${who.other || 'the other one'} fill this one together.`),
    goal.why && h('p', { class: 'why quote' }, goal.why),
    isMoney(goal) && h('div', null, h('button', { type: 'button', class: 'quiet', onclick: again(() => changeSavings(goal)) }, 'Which savings count?')),
    h('section', { class: 'block' }, h('h3', null, 'Steps'), all.length > 0 && h('ul', null, all.map((s) => stepRow(s, goal, ''))), h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => stepSheet(goal, null) }, 'Add a step'))),
    !isHabit(goal) && log.length > 0 &&
      h(
        'section',
        { class: 'block' },
        h('h3', null, 'Logged here'),
        h(
          'ul',
          null,
          log.map((e) =>
            h('li', null, h('span', null, nice(e.day, { weekday: 'short', month: 'short', day: 'numeric' }), h('small', { class: 'soft' }, ` ${show(goal, e.amount ?? 1)}`)), h('button', { type: 'button', class: 'quiet', 'aria-label': `Remove ${nice(e.day)}`, onclick: again(() => (quietly(unlog(e.id)), toast('Removed', 'Undo', () => quietly(relog(e.id, goal.id))))) }, 'Remove')),
          ),
        ),
      ),
  );
  shown = goal.id;
}
/** One goal on the dashboard, with a plus when you log it yourself. */
export function goalCard(g: Goal, k: Known) {
  const p = progress(g, k.w);
  const step = nextStep(steps(), g.id);
  return h(
    'section',
    { class: `card goal ${g.area}`, 'aria-label': g.name },
    h('button', { type: 'button', class: 'name', 'aria-label': `${g.name}, ${p.says}`, onclick: () => goalSheet(g) }, h('b', null, g.name), h('small', { class: 'soft' }, p.says)),
    !isHabit(g) && byHand(g, k.w) && h('button', { type: 'button', class: 'plus', 'aria-label': `${g.name}: ${isMoney(g) ? 'add an amount' : 'add 1'}`, onclick: () => (isMoney(g) ? amountSheet(g) : saved(g, 1)) }, icon('plus')),
    bar(p.share, p.says),
    h('small', { class: 'soft next-step' }, step ? step.name : ''),
  );
}
/** In short, where the screen above already shows the week. */
export function goalRows(all: Goal[], short = false) {
  const k = known();
  if (!all.length) return null;
  return h(
    'section',
    { class: `block goals${short ? ' short' : ''}`, 'aria-label': 'Goals' },
    h(
      'ul',
      null,
      all.map((g) => {
        const p = progress(g, k.w);
        const says = saysOf(g, k);
        const step = nextStep(steps(), g.id);
        return h('li', { class: g.area }, h('button', { type: 'button', class: 'name', 'aria-label': `${g.name}, ${says}`, onclick: () => goalSheet(g) }, h('span', { class: 'of' }, h('span', null, g.name), h('span', { class: 'soft' }, says)), !short && (isHabit(g) ? sevenDays(g, k.w, false) : bar(p.share, p.says)), !short && all.length > 1 && step && h('small', { class: 'soft' }, `Next: ${step.name}`)));
      }),
    ),
  );
}
