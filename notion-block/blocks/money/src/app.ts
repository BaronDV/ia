/** One person's cutoff on one page: what's left, what was spent, the bills and the limits. */
import { add, diff, nice, today } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { close, field, openSheet, sheet, toast, valid } from '../../today/src/ui';
import { amountBox, expenseSheet, quietly, type Any } from './add';
import { BILLS, SAVINGS, at, lines, look, now, opening, room, setOnce, settle, shared, spend, spending, sums, watch, who } from './data';
import { formScreen, openForm } from './form';
import { bar, span, turner } from './parts';
import { usual, type Cutoff } from './paydays';
import { problem } from './rows';
import { money, often, onlyFor, owed, payOf, perDay, share, within, type Bill, type Shared, type Sums } from './sums';

let root: HTMLElement;
let names: string[] = [];
/** The cutoff on screen, or nothing for the one we're in. */
let viewing = '';
let planning = false;
/** Everyone starts with the form, once. */
let greeted = false;

/* ---------- Which cutoff ---------- */
function go(key: string) {
  viewing = key === now().key ? '' : key;
  earlier = false;
  if (viewing) look(viewing);
  render();
}
/** Another pay or payday, for this cutoff alone. */
function cutoffSheet(c: Cutoff) {
  const pay = payOf(lines(), c.key);
  const amount = amountBox('once', 'Pay this cutoff', pay?.amount ?? null, false);
  const { min, max } = room(c.key);
  const day = h('input', { id: 'payday', type: 'date', required: true, value: c.from, min: add(min, 1), max: add(max, -1) });
  const act = openSheet(
    span(c),
    {
      label: 'Save',
      run() {
        amount.check(true);
        if (!valid(amount.input, day)) return;
        close();
        quietly(setOnce(c.key, amount.value, day.value));
      },
    },
    h('p', { class: 'soft' }, 'This changes this cutoff only. For your usual pay, change your plan.'),
    amount.el,
    field('Paid on', day),
    (c.from !== usual(c.key) || (pay && onlyFor(pay, c.key))) && h('div', null, h('button', { type: 'button', class: 'quiet', onclick: () => (close(), quietly(setOnce(c.key, null, usual(c.key)))) }, 'Back to usual')),
  );
  amount.input.addEventListener('keydown', (e) => e.key === 'Enter' && act?.click());
}

/* ---------- The top ---------- */
function top(c: Cutoff, s: Sums) {
  const here = !viewing;
  const days = diff(c.to, today()) + 1;
  const day = s.left === null ? 0 : perDay(s.left, days);
  const [amount, words] =
    s.left === null ? [money(s.spent), here ? 'spent so far' : 'spent'] : s.left < 0 ? [money(-s.left), 'over'] : [money(s.left), here ? 'left to spend' : 'was left'];
  const share = s.free && s.free > 0 ? Math.min(1, s.spent / s.free) : s.spent ? 1 : 0;
  return h(
    'header',
    null,
    turner(c, now().key, go, h('p', null, span(c))),
    h('h1', null, h('span', null, amount), ' ', h('small', null, words)),
    s.free !== null && h('div', { class: 'line', role: 'img', 'aria-label': `${money(s.spent)} of ${money(s.free)} spent` }, h('b', { style: `width:${share * 100}%` })),
    h('p', { class: 'soft' }, here && s.left !== null && s.left > 0 ? `About ${money(day)} a day until ${nice(add(c.to, 1))}.` : s.free === null ? '' : `${money(s.spent)} spent of ${money(s.free)}.`),
    h('div', null, h('button', { type: 'button', class: 'quiet', onclick: () => cutoffSheet(c) }, `Paid on ${nice(c.from, { weekday: 'short', month: 'short', day: 'numeric' })}`)),
  );
}
function adding(c: Cutoff) {
  const day = within(today(), c) ? today() : c.to;
  const quick = viewing ? [] : often(spending.rows());
  return h(
    'section',
    { class: 'adding', 'aria-label': 'Add an expense' },
    h('button', { type: 'button', class: 'pill strong', onclick: () => expenseSheet(null, day) }, 'Add an expense'),
    quick.length > 0 &&
      h(
        'div',
        { class: 'chips' },
        quick.map((q) =>
          h(
            'button',
            {
              type: 'button',
              'aria-label': `Add ${q.name}, ${money(q.amount)}`,
              onclick() {
                const made = spend({ name: q.name, amount: q.amount, category: q.category, day: today() });
                quietly(made);
                toast(`${q.name}: ${money(q.amount)}`, 'Undo', () => quietly(made.then(spending.remove)));
              },
            },
            q.name,
            h('span', { class: 'soft' }, ` ${money(q.amount)}`),
          ),
        ),
      ),
  );
}
function owing() {
  const open = shared.rows().filter((s) => s.split && !s.settled);
  const due = owed(open);
  if (!due) return null;
  return h(
    'section',
    { class: 'owing' },
    h('p', null, due > 0 ? `${who.other} owes you ` : `You owe ${who.other} `, h('b', null, money(Math.abs(due)))),
    h(
      'button',
      {
        type: 'button',
        class: 'pill',
        onclick() {
          quietly(settle(open));
          toast('Settled', 'Undo', () => quietly(settle(open, false)));
        },
      },
      'Settled',
    ),
  );
}

/* ---------- What was spent ---------- */
const DAYS = 4;
let earlier = false;
const dayName = (day: string) => (day === today() ? 'Today' : day === add(today(), -1) ? 'Yesterday' : nice(day, { weekday: 'long', month: 'short', day: 'numeric' }));
const sharedNote = (s: Shared) => {
  const mine = s.me >= s.other;
  return s.split ? `Split, ${mine ? 'you' : who.other} paid ${money(s.me + s.other)}` : mine ? 'Your treat' : `${who.other}’s treat`;
};
function spent(c: Cutoff, s: Sums) {
  const paid = new Set([...s.bills, ...s.savings].map((b) => b.paid?.id));
  type One = Any & { amount: number; note: string };
  const all: One[] = [
    ...spending.rows().filter((one) => within(one.day, c) && !paid.has(one.id)).map((own): One => ({ own, amount: own.amount, note: '' })),
    ...shared.rows().filter((one) => within(one.day, c)).map((both): One => ({ both, amount: share(both), note: sharedNote(both) })),
  ];
  const row = (e: One) => (e.own ?? e.both)!;
  const days = [...new Set(all.map((e) => row(e).day))].sort().reverse();
  const shown = earlier ? days : days.slice(0, DAYS);
  return h(
    'section',
    { class: 'block spent' },
    h('div', { class: 'head' }, h('h2', null, 'Spent'), days.length > 0 && h('p', { class: 'soft' }, money(s.spent))),
    !days.length && h('p', { class: 'soft' }, viewing ? 'Nothing in this cutoff.' : 'Nothing yet this cutoff.'),
    shown.map((day) =>
      h(
        'div',
        null,
        h('h3', null, dayName(day)),
        h(
          'ul',
          null,
          all
            .filter((e) => row(e).day === day)
            .sort((a, b) => row(b).made.localeCompare(row(a).made))
            .map((e) => {
              const { name, category } = row(e);
              const small = [name !== category && category, e.note].filter(Boolean).join(' · ');
              return h('li', null, h('button', { type: 'button', class: 'name', 'aria-label': `Change ${name || category}, ${money(e.amount)}`, onclick: () => expenseSheet(e) }, h('span', null, name || category || 'Expense'), small && h('small', { class: 'soft' }, small)), h('b', { class: e.amount ? '' : 'soft' }, money(e.amount)));
            }),
        ),
      ),
    ),
    days.length > shown.length && h('button', { type: 'button', class: 'quiet', onclick: () => ((earlier = true), render()) }, 'Show earlier days'),
  );
}

/* ---------- Bills, savings and limits ---------- */
/** What was just ticked, so only that circle moves. */
let ticked = { id: '', at: 0 };
function bill(b: Bill, c: Cutoff, category: string) {
  const day = within(today(), c) ? today() : c.from;
  const { line, paid } = b;
  const pay = (amount: number) => {
    ticked = { id: line.id, at: Date.now() };
    return spend({ name: line.name, amount, category, day }, line.id);
  };
  const other = () => {
    const amount = amountBox('bill', 'How much was it this time?', line.amount);
    const act = openSheet(line.name, { label: 'Paid', run: () => (amount.check(), valid(amount.input) && (close(), quietly(pay(amount.value!)))) as unknown as void }, amount.el);
    amount.input.addEventListener('keydown', (e) => e.key === 'Enter' && act?.click());
  };
  const fresh = ticked.id === line.id && Date.now() - ticked.at < 400;
  return h(
    'li',
    { class: `bill${paid ? ' over' : ''}` },
    h('button', { type: 'button', class: `tick${paid ? ' done' : ''}${fresh ? ' fresh' : ''}`, 'aria-label': `${line.name}: ${category === BILLS ? 'paid' : 'put away'}`, 'aria-pressed': String(!!paid), onclick: () => quietly(paid ? spending.remove(paid.id) : pay(line.amount)) }, h('i', null, paid && icon('tick'))),
    h('button', { type: 'button', class: 'name', 'aria-label': `Change ${line.name}, ${money(paid?.amount ?? line.amount)}`, onclick: () => (paid ? expenseSheet({ own: paid }) : other()) }, h('span', null, line.name)),
    h('b', null, money(paid?.amount ?? line.amount)),
  );
}
const ticks = (name: string, all: Bill[], c: Cutoff, category: string) => {
  if (!all.length) return null;
  const done = all.filter((b) => b.paid).length;
  return h('section', { class: 'block' }, h('div', { class: 'head' }, h('h2', null, name), h('p', { class: 'soft' }, `${done} of ${all.length} done`)), h('ul', null, all.map((b) => bill(b, c, category))));
};
function limits(s: Sums) {
  if (!s.limits.length) return null;
  return h(
    'section',
    { class: 'block limits' },
    h('h2', null, 'Limits'),
    s.limits.map(({ line, used }) =>
      h('div', null, h('p', null, h('span', null, line.name), h('span', { class: 'soft' }, used > line.amount ? `${money(used - line.amount)} over ${money(line.amount)}` : `${money(used)} of ${money(line.amount)}`)), bar(used / line.amount)),
    ),
  );
}
function where(s: Sums) {
  if (s.categories.length < 2) return null;
  const most = s.categories[0]![1];
  return h('section', { class: 'block limits' }, h('h2', null, 'Where it went'), s.categories.map(([name, amount]) => h('div', null, h('p', null, h('span', null, name), h('span', { class: 'soft' }, money(amount))), bar(amount / most))));
}

/* ---------- The page ---------- */
const plan = (last: boolean) => {
  openForm(last);
  planning = true;
  render();
  window.scrollTo(0, 0);
};
/** The form while you plan, or nothing. */
export const form = () => (planning ? formScreen(() => ((planning = false), render(), window.scrollTo(0, 0)), render) : null);
/** The cutoff on screen: its top, and two columns. */
export function cutoffParts() {
  const c = viewing ? at(viewing) : now();
  const s = sums(c.key);
  const side = [ticks(BILLS, s.bills, c, BILLS), ticks(SAVINGS, s.savings, c, SAVINGS), limits(s), where(s)].filter((el) => !!el);
  const invite = s.pay === null && !viewing && h('button', { type: 'button', class: 'invite', onclick: () => plan(lines().length > 0) }, h('span', null, 'Plan your cutoffs'), h('span', { class: 'soft' }, 'Add your pay to see what’s left to spend'));
  return [
    top(c, s),
    h('div', { class: 'first-half' }, invite, adding(c), owing(), spent(c, s)),
    h('div', { class: 'second-half' }, side.map((el) => el!), !invite && h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => plan(true) }, 'Change my plan'))),
  ];
}
function page() {
  const wrong = problem();
  if (wrong) return h('main', null, h('p', { class: 'bad', role: 'alert' }, wrong));
  if (opening()) return h('main', null, h('p', { class: 'soft' }, 'Opening your expenses…'));
  if (!greeted) {
    greeted = true;
    if (!lines().length) planning = true;
  }
  const asked = form();
  return asked ? h('main', { class: 'planning' }, asked) : h('main', { class: 'cutoff' }, cutoffParts());
}
/** Draws the page around these screens, when they're part of another app. */
let around: (() => void) | null = null;
export const inside = (draw: () => void) => void (around = draw);
/** Back to this cutoff, for the next visit. */
export const reset = () => {
  viewing = '';
  earlier = false;
};
export function render() {
  if (around) return around();
  const focused = document.activeElement as HTMLElement | null;
  const label = focused?.getAttribute('aria-label') ?? focused?.textContent;
  // Each of them has a colour.
  root.className = names[1] && names[1] === who.me ? 'second' : 'first';
  root.replaceChildren(page());
  if (label && !focused?.isConnected) [...root.querySelectorAll<HTMLElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === label)?.focus({ preventScroll: true });
}
export function start(el: HTMLElement, people: string[] = []) {
  root = el;
  names = people;
  let shown = '';
  const update = () => {
    // While someone types in the form, only its lists follow along.
    if (planning && root.querySelector('.plan')) return void formScreen(() => {}, render);
    render();
  };
  // Ask for the lists first, so an empty page is never taken for a new one.
  watch(update);
  render();
  const roll = () => {
    if (shown === today()) return;
    shown = today();
    if (!sheet().open && !planning) render();
  };
  roll();
  setInterval(roll, 30_000);
  document.addEventListener('visibilitychange', () => !document.hidden && roll());
}
