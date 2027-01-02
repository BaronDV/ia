/** A big screen has room for a menu that stays, and everything at a glance next to it. */
import { add, diff, nice } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { expenseSheet } from '../../money/src/add';
import * as purse from '../../money/src/data';
import { money, perDay } from '../../money/src/sums';
import { actOf, finish, note } from './act';
import { categoryOf, gentle, goalsIn, has, nameOf, options, todayIn, type Category, type Known } from './categories';
import { goals, trips, who } from './data';
import { goalCard, saved, sevenDays } from './goal-view';
import { running } from './goals';
import { gymDay, kindWords } from './gym';
import { trains } from './gym-view';
import { ahead, countdown, ready, whenIs } from './plans';
import { tickMark } from './steps';
import { tripSheet } from './trips';

const LINES: Record<'home' | 'again' | Category, string> = {
  home: 'M4 11l8-6.5 8 6.5v8.5h-5.5v-5.5h-5v5.5H4z',
  gym: 'M7 8v8M17 8v8M4 10.2v3.6M20 10.2v3.6M7 12h10',
  money: 'M4.5 7.5h14a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17V7a1.5 1.5 0 0 1 1.5-1.5H17M16 13h.01',
  trips: 'M12 20.5s6.5-5.6 6.5-10.3a6.5 6.5 0 0 0-13 0c0 4.7 6.5 10.3 6.5 10.3zM12 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z',
  learning: 'M12 7.2C10.3 5.8 7.6 5.3 4.5 5.5v12c3.1-.2 5.8.3 7.5 1.7 1.7-1.4 4.4-1.9 7.5-1.7v-12c-3.1-.2-5.8.3-7.5 1.7zM12 7.2v12',
  work: 'M4.5 8.5h15v10h-15zM9 8.5V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2.5M4.5 13h15',
  other: 'M12 5.5v13M5.5 12h13',
  again: 'M18.5 12a6.5 6.5 0 1 1-2-4.7M17 4v3.6h-3.6',
};
function line(name: keyof typeof LINES) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', LINES[name]);
  svg.append(path);
  return svg;
}

export type Moves = { go: (to: 'home' | Category, trip?: string) => void; turn: (c: Category) => number; another: (c: Category) => void; settle: (c: Category) => void; money: string };
/** The menu on the left. */
export function menu(at: string, k: Known, m: Moves) {
  const item = (to: 'home' | Category, name: string) => h('button', { type: 'button', 'aria-current': at === to && 'page', onclick: () => m.go(to) }, line(to), h('span', null, name));
  return h('nav', { class: 'menu', 'aria-label': 'Menu' }, h('p', { class: 'whose' }, who.me ? `${who.me}’s year` : 'My year'), item('home', 'Home'), has(k).map((c) => item(c, nameOf(c, goals()))));
}

const card = (name: string, title: string, run: (() => void) | null, ...kids: Parameters<typeof h>[2][]) => h('section', { class: `card ${name}`, 'aria-label': title }, h('h2', null, run ? h('button', { type: 'button', onclick: run }, title) : title), ...kids);
const bar = (share: number, words: string) => h('div', { class: 'line', role: 'img', 'aria-label': words }, h('b', { style: `width:${Math.min(1, Math.max(0, share)) * 100}%` }));

/** One line for each category, and a tick for what you can do right here. */
function todayCard(k: Known, m: Moves) {
  const row = (c: Category) => {
    const now = todayIn(c, k, m.turn(c));
    const act = actOf(now);
    const name = nameOf(c, goals());
    const says = c === 'money' ? m.money : now.says;
    const first = c === 'money' ? null : now.done ? h('span', { class: 'tick done', role: 'img', 'aria-label': 'Done' }, h('i', null, icon('tick'))) : act ? tickMark(`today ${c}`, now.says, false, () => (m.settle(c), finish(act, k.w.today))) : null;
    return h(
      'li',
      { class: `task${now.done && c !== 'money' ? ' over' : ''}` },
      first ?? h('span', { class: 'tick', 'aria-hidden': 'true' }, line(c)),
      h('button', { type: 'button', class: 'name', 'aria-label': `${name}: ${says}`, onclick: () => m.go(c) }, h('span', null, says), h('small', { class: 'soft' }, [name, act && c !== 'money' ? note(act, c, k.w.today) : ''].filter(Boolean).join(' · '))),
      act && c !== 'money' && options(c, k).length > 1 && h('button', { type: 'button', class: 'again', 'aria-label': `Something else for ${name}`, title: 'Something else', onclick: () => m.another(c) }, line('again')),
    );
  };
  return card('today', 'Today', null, h('ul', null, has(k).map(row)));
}
function moneyCard(k: Known, m: Moves) {
  if (!purse.lines().length) return card('purse', 'Money', () => m.go('money'), h('p', { class: 'soft' }, 'Plan your cutoffs, and see what’s left to spend.'), h('div', null, h('button', { type: 'button', class: 'pill strong', onclick: () => m.go('money') }, 'Start')));
  const c = purse.now();
  const s = purse.sums(c.key);
  const left = s.left ?? s.spent;
  const days = diff(c.to, k.w.today) + 1;
  return card(
    'purse',
    'Money',
    () => m.go('money'),
    h('p', { class: 'figure' }, h('b', null, money(Math.abs(left))), h('span', { class: 'soft small' }, s.left === null ? 'spent so far' : left < 0 ? 'over' : 'left to spend')),
    s.free !== null && s.free > 0 && bar(s.spent / s.free, `${money(s.spent)} of ${money(s.free)} spent`),
    s.left !== null && left > 0 && h('p', { class: 'soft small' }, `About ${money(perDay(left, days))} a day until ${nice(add(c.to, 1))}`),
    h('div', null, h('button', { type: 'button', class: 'pill strong', onclick: () => expenseSheet(null) }, 'Add an expense')),
  );
}
function gymCard(k: Known, m: Moves) {
  const goal = trains(goalsIn('gym', goals(), k.w.today));
  const week = goal && sevenDays(goal, k.w, true);
  if (gentle(k)) {
    const now = todayIn('gym', k, m.turn('gym'));
    return card('gym', 'Gym', () => m.go('gym'), h('p', { class: 'figure small' }, now.says), week, now.done ? h('p', { class: 'soft small' }, kindWords(k.w.me.log.length)) : h('div', { class: 'acts' }, goal && h('button', { type: 'button', class: 'pill strong', onclick: () => saved(goal, null, 'Logged') }, 'I did it'), h('button', { type: 'button', class: 'pill', onclick: () => m.another('gym') }, 'Another idea')));
  }
  const day = gymDay(k.gym, k.w.today);
  return card('gym', 'Gym', () => m.go('gym'), h('p', { class: 'figure small' }, day.says), week, h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => m.go('gym') }, day.done || day.rest ? 'Open' : `Open session ${day.session}`)));
}
function tripCard(k: Known, m: Moves) {
  const [next] = ahead(trips());
  if (!next) return card('next', 'Trips', () => m.go('trips'), h('p', { class: 'soft' }, 'Nothing planned yet.'), h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => tripSheet(null, (id) => m.go('trips', id)) }, 'Plan a trip')));
  const r = ready(k.items, next.id);
  return card(
    'next',
    'Next trip',
    () => m.go('trips'),
    h('button', { type: 'button', class: 'figure small', 'aria-label': `Open ${next.name}`, onclick: () => m.go('trips', next.id) }, next.name),
    h('p', { class: 'soft' }, [whenIs(next), countdown(next, k.w.today)].filter(Boolean).join(' · ')),
    r.all > 0 && bar(r.done / r.all, `${r.done} of ${r.all} ready`),
    h('p', { class: 'soft small' }, r.all ? `${r.done} of ${r.all} ready` : 'Needs a checklist'),
  );
}
export function board(k: Known, m: Moves) {
  const all = has(k);
  // The gym has its own card, with the days.
  const rest = running(goals(), k.w.today).filter((g) => categoryOf(g) !== 'gym');
  return h('div', { class: 'board' }, todayCard(k, m), all.includes('money') && moneyCard(k, m), all.includes('gym') && gymCard(k, m), all.includes('trips') && tripCard(k, m), rest.length > 0 && h('div', { class: 'small-cards' }, rest.map((g) => goalCard(g, k))));
}
