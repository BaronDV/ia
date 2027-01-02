/** Two people's cutoff, side by side. It only reads, and leaves out what each of them earns. */
import { today } from '../../today/src/dates';
import { h } from '../../today/src/dom';
import { bar, span, turner } from '../../money/src/parts';
import { cutoff, cutoffOf } from '../../money/src/paydays';
import { names, planIn, problem, sharedIn, spendingIn, state } from '../../money/src/rows';
import { add, money, movedIn, owed, share, within, type Shared } from '../../money/src/sums';

const WHO = ['first', 'second'] as const;
type Who = (typeof WHO)[number];
let root: HTMLElement;
let viewing = '';
const tell = () => render();
const lists = Object.fromEntries(WHO.map((who) => [who, { spending: spendingIn(`${who}_spending`, tell), plan: planIn(`${who}_budget`, tell) }])) as Record<Who, { spending: ReturnType<typeof spendingIn>; plan: ReturnType<typeof planIn> }>;
const shared = sharedIn('shared', tell);
let called = { me: '', other: '' };
const nameOf = (who: Who) => (who === 'first' ? called.me : called.other) || (who === 'first' ? 'Green' : 'Pink');
/** What they share, seen from one side. */
const from = (who: Who) => (s: Shared): Shared => (who === 'first' ? s : { ...s, me: s.other, other: s.me });
/** Each of them can have moved a payday. */
const moved = (who: Who) => movedIn(lists[who].plan.rows());
const now = () => cutoffOf(today(), moved('first')).key;

function go(key: string) {
  viewing = key === now() ? '' : key;
  for (const who of WHO) {
    const c = cutoff(key, moved(who));
    lists[who].spending.look(c.from, c.to);
  }
  render();
}

function page() {
  const wrong = problem();
  if (wrong) return h('p', { class: 'bad', role: 'alert' }, wrong);
  if (state.waiting.size) return h('p', { class: 'soft' }, 'Opening your money…');
  const key = viewing || now();
  const c = cutoff(key, moved('first'));
  const sides = WHO.map((who) => ({ who, name: nameOf(who), s: add(cutoff(key, moved(who)), lists[who].plan.rows(), lists[who].spending.rows(), shared.rows().map(from(who))) }));
  const both = sides.reduce((n, { s }) => n + s.spent, 0);
  const due = owed(shared.rows());
  const categories = [...new Set(sides.flatMap(({ s }) => s.categories.map(([name]) => name)))]
    .map((name) => ({ name, parts: sides.map(({ s }) => s.categories.find(([one]) => one === name)?.[1] ?? 0) }))
    .sort((a, b) => b.parts[0]! + b.parts[1]! - a.parts[0]! - a.parts[1]!);
  const most = Math.max(1, ...categories.flatMap(({ parts }) => parts));
  const ours = shared.rows().filter((s) => within(s.day, c)).sort((a, b) => `${b.day}${b.made}`.localeCompare(`${a.day}${a.made}`));
  const payer = (s: Shared) => nameOf(s.me >= s.other ? 'first' : 'second');
  return [
    h('header', null, turner(c, now(), go, h('p', null, span(c))), h('h1', null, h('span', null, money(both)), ' ', h('small', null, viewing ? 'spent together' : 'spent together so far'))),
    h(
      'div',
      { class: 'pair' },
      sides.map(({ who, name, s }) =>
        h(
          'section',
          { class: `card ${who}` },
          h('h2', null, name),
          h('p', { class: 'big' }, money(s.spent)),
          h('p', { class: 'soft' }, 'spent'),
          s.free !== null && s.free > 0 && bar(s.spent / s.free, `${money(s.spent)} of ${money(s.free)} spent`),
          h('p', { class: 'left' }, s.left === null ? 'No plan yet' : s.left < 0 ? `${money(-s.left)} over` : `${money(s.left)} ${viewing ? 'was left' : 'left to spend'}`),
        ),
      ),
    ),
    due !== 0 && h('p', { class: 'owing' }, `${nameOf(due > 0 ? 'second' : 'first')} owes ${nameOf(due > 0 ? 'first' : 'second')} `, h('b', null, money(Math.abs(due)))),
    h(
      'div',
      { class: 'halves' },
      categories.length > 0 &&
        h(
          'section',
          { class: 'block' },
          h('h2', null, 'Where it went'),
          categories.map(({ name, parts }) =>
            h('div', { class: 'category' }, h('h3', null, name), sides.map(({ who, name: person }, i) => h('div', { class: who }, parts[i] ? bar(parts[i]! / most) : h('span', null), h('p', null, h('span', { class: 'hide' }, `${person}: `), money(parts[i]!))))),
          ),
        ),
      ours.length > 0 &&
        h(
          'section',
          { class: 'block' },
          h('h2', null, 'Splits and treats'),
          h(
            'ul',
            null,
            ours.map((s) =>
              h('li', null, h('div', { class: 'name' }, h('span', null, s.name || s.category), h('small', { class: 'soft' }, s.split ? `Split, ${payer(s)} paid${s.settled ? ' · Settled' : ''}` : `${payer(s)}’s treat`)), h('b', null, money(s.split ? s.me + s.other : share(s) || s.other))),
            ),
          ),
        ),
    ),
  ];
}
function render() {
  const label = document.activeElement?.getAttribute('aria-label');
  const all = page();
  root.replaceChildren(h('main', { class: 'overview' }, ...(Array.isArray(all) ? all : [all])));
  if (label) [...root.querySelectorAll<HTMLElement>('button')].find((b) => b.getAttribute('aria-label') === label)?.focus({ preventScroll: true });
}
export function start(el: HTMLElement) {
  root = el;
  called = names(tell);
  for (const who of WHO) {
    lists[who].plan.follow('all');
    lists[who].spending.watch();
  }
  shared.follow('all', { sorts: [{ key: 'day', direction: 'descending' }] });
  render();
  let shown = today();
  const roll = () => {
    if (shown === today()) return;
    shown = today();
    render();
  };
  setInterval(roll, 30_000);
  document.addEventListener('visibilitychange', () => !document.hidden && roll());
}
