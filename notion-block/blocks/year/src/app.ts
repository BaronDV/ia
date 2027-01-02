/** One person's year: a line for each part of it, and one part at a time. On a big screen, a menu and a dashboard. */
import { add, monday, nice, today } from '../../today/src/dates';
import { cutoffParts, form, inside, reset } from '../../money/src/app';
import * as purse from '../../money/src/data';
import { h, icon } from '../../today/src/dom';
import { sheet, toast } from '../../today/src/ui';
import { problem } from '../../money/src/rows';
import { actOf, edit, finish, note } from './act';
import { board, menu, type Moves } from './board';
import { goalsIn, has, lastSeen, nameOf, options, slipped, todayIn, type Category, type Known, type Slipped, type Today } from './categories';
import { startCheckIn } from './checkin';
import { bringBack, changeItem, changeStep, closed, focus, goals, known, opening, removeStep, steps, trips, watch, who, word } from './data';
import { keepTyped, onDraw, screen } from './flow';
import { follow, goalRows, logging } from './goal-view';
import { running, toClose, type World } from './goals';
import { dayName } from './gym';
import { gymScreen } from './gym-view';
import { celebrate, rewards } from './milestones';
import { milestoneName, reached } from './plans';
import { moneySays } from './purse';
import { quietly, whenDue } from './steps';
import { tripList, tripPage, tripSheet } from './trips';

let root: HTMLElement;
let names: string[] = [];
type Place = 'home' | 'away' | Category;
let at: Place = 'home';
/** The trip on screen, inside Trips. */
let trip = '';
/** How often you asked for something else, in each category. */
const turns = new Map<Category, number>();
/** The last day you were here, as it was when the page opened. */
let since: string | null = null;
function go(to: Place, id = '') {
  reset();
  at = to;
  trip = id;
  render();
  window.scrollTo(0, 0);
}
/** From here on there's room for the menu. */
const wide = matchMedia('(min-width: 800px)');
const moves = (k: Known): Moves => ({
  go,
  turn: (c) => turns.get(c) ?? 0,
  another: (c) => (turns.set(c, (turns.get(c) ?? 0) + 1), render()),
  settle: (c) => void turns.delete(c),
  money: moneyNow(k.w.today),
});
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const back = (to: () => void, name: string) => h('div', { class: 'bar' }, h('button', { type: 'button', onclick: to }, name));

/** The money line comes from the cutoff you're in. */
function moneyNow(today: string) {
  const c = purse.now();
  const s = purse.sums(c.key);
  const open = (all: typeof s.bills) => all.filter((b) => !b.paid).map((b) => b.line.name);
  return moneySays({ planned: purse.lines().length > 0, savings: open(s.savings), bills: open(s.bills), left: s.left, spent: s.spent, from: c.from, to: c.to, next: add(c.to, 1) }, today);
}

/* ---------- Home ---------- */
const card = (name: string, note: string, run: () => void) => h('button', { type: 'button', class: 'end ready', onclick: run }, h('span', null, name), h('span', { class: 'soft' }, note));
/** At most one thing that waits for you: a reward, or the check-in on Sunday. */
function waiting(w: World) {
  const [won] = reached(running(goals(), w.today), w);
  if (won) return card(`You reached ${milestoneName(won.goal, won.mark.at)}!`, `${won.goal.name}. Time for your reward`, () => celebrate(won));
  const mon = toClose(w.today, closed);
  const used = steps().length > 0 || w.me.log.length > 0;
  return mon && used ? card(mon === monday(w.today) ? 'Look back on your week' : 'Time for your Sunday check-in', 'A few minutes, together', () => startCheckIn(mon)) : null;
}
const top = (k: Known) => h('header', null, h('p', { class: 'soft' }, nice(k.w.today, { weekday: 'long', month: 'long', day: 'numeric' })), h('h1', null, word() || `Your ${k.w.today.slice(0, 4)}`), focus() && h('div', { class: 'aim' }, h('p', { class: 'small soft' }, 'What matters most this week'), h('p', { class: 'why pre' }, focus())));
function home(k: Known) {
  const all = has(k);
  const gone = slipped(k, since ?? '').length;
  const missed = gone > 0 && h('div', null, h('button', { type: 'button', class: 'quiet', onclick: () => go('away') }, `Since ${dayName(since!, k.w.today)}: ${many(gone, 'thing')}`));
  if (wide.matches && all.length) return [top(k), waiting(k.w), missed, board(k, moves(k))];
  return [
    h(
      'div',
      { class: 'half' },
      top(k),
      waiting(k.w),
    ),
    h(
      'div',
      { class: 'half' },
      all.length
        ? h(
            'ul',
            { class: 'cats' },
            all.map((c) => {
              const now: Pick<Today, 'says' | 'done'> = c === 'money' ? { says: moneyNow(k.w.today), done: false } : todayIn(c, k, turns.get(c));
              return h('li', null, h('button', { type: 'button', onclick: () => go(c), 'aria-label': `${nameOf(c, goals())}: ${now.says}${now.done ? ', done' : ''}` }, h('small', null, nameOf(c, goals())), h('span', null, now.says), now.done && h('i', { class: 'got' }, icon('tick'))));
            }),
          )
        : h('p', { class: 'soft' }, 'No goals yet. Add them in Today.'),
      missed,
    ),
  ];
}

/* ---------- After a while away ---------- */
function away(k: Known) {
  const all = slipped(k, since ?? '');
  const now = { due: k.w.today };
  const row = (one: Slipped) => {
    const [name, small] = one.kind === 'gym' ? ['Gym', `No session for ${many(one.days, 'day')}`] : one.kind === 'step' ? [one.step.name, `${one.goal.name} · ${whenDue(one.step.due)}`] : [one.item.name, `${one.trip.name} · ${whenDue(one.item.due)}`];
    const today = () => (one.kind === 'gym' ? go('gym') : quietly(one.kind === 'step' ? changeStep(one.step, now) : changeItem(one.item, now)));
    const drop = () => {
      if (one.kind === 'step') {
        quietly(removeStep(one.step.id));
        toast('Let go', 'Undo', () => quietly(bringBack(one.step.id)));
      } else if (one.kind === 'item') {
        quietly(changeItem(one.item, { due: '' }));
        toast('No day for now', 'Undo', () => quietly(changeItem({ ...one.item, due: '' }, { due: one.item.due })));
      }
    };
    return h('li', { class: 'slip' }, h('div', null, h('p', null, name!), h('p', { class: 'small soft' }, small!)), h('div', { class: 'acts' }, h('button', { type: 'button', class: 'pill', 'aria-label': `${name}: today`, onclick: today }, 'Today'), one.kind !== 'gym' && h('button', { type: 'button', class: 'quiet', 'aria-label': `${name}: ${one.kind === 'step' ? 'let go' : 'no day for now'}`, onclick: drop }, one.kind === 'step' ? 'Let go' : 'Later')));
  };
  return [h('div', { class: 'half' }, back(() => go('home'), 'Back'), h('header', null, h('h1', null, 'Welcome back'), h('p', { class: 'needs' }, all.length ? `Since ${dayName(since!, k.w.today)}. Pick what still matters.` : 'All sorted.'))), h('div', { class: 'half' }, all.length > 0 && h('ul', null, all.map(row)))];
}

/* ---------- One category ---------- */
/** Today's thing, large, with what you can do about it. */
function suggestion(c: Category, now: Today, k: Known) {
  const turn = turns.get(c) ?? 0;
  const another = () => {
    turns.set(c, turn + 1);
    render();
  };
  const settle = () => turns.delete(c);
  if (now.kind === 'none') return c === 'trips' ? null : h('section', { class: 'block now' }, h('p', { class: 'big' }, now.says));
  if (now.done) return h('section', { class: 'block now' }, h('h2', { class: 'label' }, 'Today'), h('p', { class: 'big done' }, h('i', { class: 'got' }, icon('tick')), now.says), h('div', null, h('button', { type: 'button', class: 'quiet', onclick: another }, 'One more?')));
  const act = actOf(now);
  if (!act) return null;
  const small = note(act, c, k.w.today);
  return h(
    'section',
    { class: 'block now' },
    h('h2', { class: 'label' }, 'Today'),
    h('button', { type: 'button', class: 'big', 'aria-label': `Change ${act.says}`, onclick: () => edit(act) }, act.says),
    small && h('p', { class: 'soft' }, small),
    h('div', { class: 'acts' }, h('button', { type: 'button', class: 'pill strong', onclick: () => (settle(), finish(act, k.w.today)) }, 'Done'), options(c, k).length > 1 && h('button', { type: 'button', class: 'pill', onclick: another }, 'Something else')),
  );
}
function category(c: Category, k: Known) {
  const mine = goalsIn(c, goals(), k.w.today);
  const turn = turns.get(c) ?? 0;
  const top = [back(() => go('home'), 'Back'), h('header', null, h('h1', null, nameOf(c, goals())))];
  if (c === 'gym') {
    const { side, rest } = gymScreen(k, mine, turn, () => (turns.set(c, turn + 1), render()), render);
    return [h('div', { class: 'half' }, ...top, ...side), h('div', { class: 'half' }, ...rest, goalRows(mine, true), rewards(mine))];
  }
  const now = todayIn(c, k, turn);
  return [h('div', { class: 'half' }, ...top, logging(mine, k.w), c === 'trips' && h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => tripSheet(null, (id) => go('trips', id)) }, 'Plan a trip')), suggestion(c, now, k)), h('div', { class: 'half' }, c === 'trips' && tripList((id) => go('trips', id)), goalRows(mine), rewards(mine))];
}

/** The expenses, with the savings goals they fill in. */
function moneyPage(k: Known) {
  const asked = form();
  if (asked) return h('main', { class: 'planning' }, asked);
  const mine = goalsIn('money', goals(), k.w.today);
  const [head, first, second] = cutoffParts();
  second!.append(...[goalRows(mine), logging(mine, k.w), rewards(mine)].filter((el): el is NonNullable<typeof el> => !!el));
  return h('main', { class: 'cutoff' }, back(() => go('home'), 'Back'), head, first, second);
}

/* ---------- The page ---------- */
function page() {
  const wrong = problem();
  if (wrong) return h('main', null, h('p', { class: 'bad', role: 'alert' }, wrong));
  if (opening()) return h('main', null, h('p', { class: 'soft' }, 'Opening your year…'));
  const k = known();
  since ??= lastSeen(k, purse.spending.rows().map((s) => s.day));
  const asked = screen();
  if (asked) return h('main', { class: 'planning' }, asked);
  const going = at === 'trips' && trips().find((t) => t.id === trip);
  if (going) return tripPage(going, () => go('trips'));
  if (at === 'money') return moneyPage(k);
  const show = at === 'home' ? home(k) : at === 'away' ? away(k) : category(at, k);
  return h('main', { class: `year ${at}` }, show);
}
export function render() {
  const asked = !opening() && screen();
  if (asked && asked.isConnected) return;
  const focused = document.activeElement as HTMLElement | null;
  // Someone types a weight. The page follows once they're done.
  if (focused?.matches('.kg')) return;
  // While the cutoff form is open, only its lists follow along.
  if (at === 'money' && !opening() && form()?.isConnected) return;
  const label = focused?.getAttribute('aria-label') ?? focused?.textContent;
  root.className = names[1] && names[1] === who.me ? 'second' : 'first';
  const main = page();
  // Questions get the whole screen.
  const beside = wide.matches && !opening() && !problem() && !main.classList.contains('planning') && has(known()).length > 0;
  root.classList.toggle('wide', beside);
  root.replaceChildren(...(beside ? [menu(at, known(), moves(known())), main] : [main]));
  follow();
  if (label && !focused?.isConnected) [...root.querySelectorAll<HTMLElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === label)?.focus({ preventScroll: true });
}
export function start(el: HTMLElement, people: string[] = []) {
  root = el;
  names = people;
  onDraw(render);
  inside(render);
  watch(render);
  purse.watch(render);
  render();
  wide.addEventListener('change', render);
  let day = today();
  const roll = () => {
    if (day === today()) return;
    day = today();
    since = null;
    turns.clear();
    if (!sheet().open) render();
  };
  setInterval(roll, 30_000);
  document.addEventListener('visibilitychange', () => (document.hidden ? keepTyped() : roll()));
}
