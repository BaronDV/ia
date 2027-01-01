/** One page for the day: three things, your habits, and a short look back at night. */
import { calc, isHabit, isMoney, show, type Entry, type Resolution } from '../../today/src/calc';
import { entriesOf, logEntry, removeEntry, state, watch as watchHabits } from '../../today/src/data';
import { add, monday, nice } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { close, field, message, openSheet, sheet, toast, tone, valid } from '../../today/src/ui';
import { DONE, GONE, OPEN, addThing, before, day, learned, leftOver, moveTo, problem, putBack, ready, rename, setStatus, things, watch, watchTasks, type Task } from './data';
import { nightScreen, openNight, saveNight } from './night';

const MOST = 3;
const ASK = ['What matters most today?', 'What else matters?', 'One more, if you can'];
const LABELS = ['First', 'Second', 'Third'];

let root: HTMLElement;
let night = false;
/** The day whose look back is finished. */
let ended = '';

/* ---------- Saving ---------- */
/** Saves in the background. What's on screen has already changed, and goes back if this fails. */
export const quietly = (save: Promise<unknown>) => void save.catch((error) => toast(message(error)));

/** What was just ticked, so only that circle moves. */
let ticked = { id: '', at: 0 };
function tick(t: Task) {
  ticked = { id: t.id, at: Date.now() };
  quietly(setStatus(t, t.status === DONE ? OPEN : DONE));
}
function letGo(t: Task) {
  quietly(setStatus(t, GONE));
  toast('Let go', 'Undo', () => quietly(putBack(t)));
}
function move(t: Task, due: string) {
  quietly(moveTo(t, due));
  toast(due === day() ? 'Added to today' : 'Moved to tomorrow', 'Undo', () => quietly(putBack(t)));
}

/* ---------- Three things ---------- */
function thingSheet(t: Task) {
  const name = h('input', { id: 'thing', value: t.name, required: true, maxlength: 200, autocomplete: 'off' });
  const save = openSheet(
    'Change this',
    {
      label: 'Save',
      run() {
        name.value = name.value.trim();
        if (!valid(name)) return;
        close();
        if (name.value !== t.name) quietly(rename(t, name.value));
      },
    },
    field('What it is', name),
    h(
      'div',
      { class: 'chips' },
      h('button', { type: 'button', onclick: () => (close(), move(t, add(day(), 1))) }, 'Move to tomorrow'),
      h('button', { type: 'button', onclick: () => (close(), letGo(t)) }, 'Let it go'),
    ),
  );
  name.addEventListener('keydown', (e) => e.key === 'Enter' && save?.click());
}
function thing(t: Task, i: number) {
  const done = t.status === DONE;
  const fresh = ticked.id === t.id && Date.now() - ticked.at < 400;
  return h(
    'li',
    { class: `thing${done ? ' over' : ''}` },
    h('b', { 'aria-hidden': 'true' }, i + 1),
    h('button', { type: 'button', class: 'name', 'aria-label': `Change ${t.name}`, onclick: () => thingSheet(t) }, t.name),
    h('button', { type: 'button', class: `log${done ? ' done' : ''}${fresh ? ' fresh' : ''}`, 'aria-label': `${t.name}: done`, 'aria-pressed': String(done), onclick: () => tick(t) }, done && icon('tick')),
  );
}

/** Stays in place while everything around it changes, so typing is never interrupted. */
const input = h('input', { id: 'next', autocomplete: 'off', maxlength: 200, enterkeyhint: 'done' });
const plus = h('button', { type: 'button', class: 'log', 'aria-label': 'Add it', hidden: true, onclick: () => addTyped() }, icon('plus'));
const place = h('b', { 'aria-hidden': 'true' });
const adder = h('div', { class: 'thing' }, place, input, plus);
input.addEventListener('input', () => (plus.hidden = !input.value.trim()));
input.addEventListener('keydown', (e) => e.key === 'Enter' && addTyped());
function addTyped() {
  const name = input.value.trim();
  if (!name || things().length >= MOST) return;
  input.value = '';
  plus.hidden = true;
  addThing(name).catch((error) => {
    // Give the words back, unless the next one is already being typed.
    if (!input.value) input.value = name;
    plus.hidden = !input.value;
    toast(message(error));
  });
  if (things().length < MOST) input.focus();
  else input.blur();
}

const count = h('p', { class: 'soft' });
const thingList = h('ol', null);
const left = h('div', { class: 'left' });
function refreshThings() {
  const all = things();
  const done = all.filter((t) => t.status === DONE).length;
  count.textContent = !all.length ? '' : done === all.length && all.length >= MOST ? 'All done' : `${done} of ${all.length} done`;
  thingList.hidden = !all.length;
  thingList.replaceChildren(...all.map(thing));
  adder.hidden = all.length >= MOST;
  place.textContent = String(all.length + 1);
  input.placeholder = ASK[all.length] ?? '';
  input.setAttribute('aria-label', `${LABELS[all.length] ?? 'Next'} thing for today`);
  const old = leftOver().slice(0, 5);
  left.hidden = !old.length;
  left.replaceChildren(
    h('h3', null, 'Left over'),
    h(
      'ul',
      null,
      old.map((t) =>
        h(
          'li',
          null,
          h('span', null, t.name, h('small', { class: 'soft' }, `From ${nice(t.due, { weekday: 'long' })}`)),
          all.length < MOST && h('button', { type: 'button', class: 'pill', 'aria-label': `Do ${t.name} today`, onclick: () => move(t, day()) }, 'Today'),
          h('button', { type: 'button', class: 'soft', 'aria-label': `Let go of ${t.name}`, onclick: () => letGo(t) }, 'Let go'),
        ),
      ),
    ),
  );
}

/* ---------- Habits ---------- */
/** A second tap while the first is still saving does nothing. */
const busy = new Set<string>();
async function log(r: Resolution, amount: number | null) {
  if (busy.has(r.id)) return;
  busy.add(r.id);
  try {
    const entry = await logEntry(r, amount, day());
    toast(`${r.name}: ${amount === null ? 'logged' : `+${show(r, amount)}`}`, 'Undo', () => quietly(removeEntry(r, entry)));
  } catch (error) {
    toast(message(error));
  } finally {
    busy.delete(r.id);
    render();
  }
}
function amountSheet(r: Resolution) {
  const amount = h('input', { id: 'amount', class: 'big', type: 'number', inputmode: 'decimal', step: 'any', min: '0.01', required: true, placeholder: '0' });
  const save = openSheet(
    `Add to ${r.name}`,
    {
      label: 'Save',
      run() {
        if (!valid(amount)) return;
        close();
        void log(r, Number(amount.value));
      },
    },
    field(r.unit ? `Amount (${r.unit})` : 'Amount', amount),
  );
  amount.addEventListener('keydown', (e) => e.key === 'Enter' && save?.click());
  amount.focus();
}
/** This week as seven dots, Monday first. */
export function weekDots(days: Set<string>, label: string, from = '', to = '9') {
  return h(
    'div',
    { class: 'week', role: 'img', 'aria-label': label },
    Array.from({ length: 7 }, (_, i) => {
      const d = add(monday(day()), i);
      return h('span', { class: [days.has(d) && 'on', d === day() && 'now', (d < from || d > to) && 'off'].filter(Boolean).join(' ') }, h('i', null), nice(d, { weekday: 'narrow' }));
    }),
  );
}
const daysOf = (entries: Entry[]) => new Set(entries.map((e) => e.day));
export function habit(r: Resolution) {
  const entries = entriesOf(r.id);
  const c = calc(r, entries, day());
  const weekly = isHabit(r);
  const done = weekly && c.loggedToday;
  const press = () => (isMoney(r) ? amountSheet(r) : void log(r, weekly ? null : 1));
  return h(
    'li',
    { class: `habit ${tone(r)}` },
    h('div', null, h('p', null, r.name), h('p', { class: 'small soft' }, c.status)),
    done
      ? h('div', { class: 'log done', role: 'img', 'aria-label': `${r.name}: done today` }, icon('tick'))
      : h('button', { type: 'button', class: 'log', 'aria-label': `${r.name}: ${weekly ? 'log today' : isMoney(r) ? 'add an amount' : 'add 1'}`, onclick: press }, icon('plus')),
    weekly
      ? weekDots(daysOf(entries), `${c.week} of ${c.goal} ${c.goal === 1 ? 'day' : 'days'} this week`, r.start, r.end)
      : h('div', { class: 'line', role: 'img', 'aria-label': `${Math.floor(c.percent)}% done` }, h('b', { style: `width:${c.percent}%;--from:${c.percent}%` })),
    c.slipping && r.why && h('p', { class: 'why' }, r.why),
  );
}
export const openHabits = () => state.resolutions.filter((r) => day() >= r.start && day() <= r.end);

/* ---------- The page ---------- */
const top = h('header', null);
const wrong = h('p', { class: 'bad', role: 'alert' });
const habits = h('section', { class: 'block' });
const first = h('div', null);
const last = h('div', null);
const page = h(
  'main',
  null,
  top,
  wrong,
  first,
  h('section', { class: 'block', 'aria-labelledby': 'things' }, h('div', { class: 'head' }, h('h2', { id: 'things' }, 'Three things'), count), thingList, adder, left),
  habits,
  last,
);

/** It waits at the end of the page by day, and moves to the top at 6pm. */
const isEvening = () => new Date().getHours() >= 18 || new Date().getHours() < 4;
function endCard() {
  const note = learned();
  const open = () => {
    openNight();
    night = true;
    render();
    window.scrollTo(0, 0);
    document.getElementById('ask')?.focus({ preventScroll: true });
  };
  const over = ended === day() || !!note;
  return h(
    'button',
    { type: 'button', class: `end${isEvening() && !over ? ' ready' : ''}`, onclick: open },
    h('span', null, over ? (note ? 'Today you learned' : 'Your day is done') : 'End your day'),
    h('span', { class: note ? 'why' : 'soft' }, note?.text ?? (over ? 'Open it again' : 'Two minutes to look back')),
  );
}

function render() {
  const focused = document.activeElement as HTMLElement | null;
  const label = focused?.getAttribute('aria-label');
  document.body.classList.toggle('night', night);
  if (night) {
    const view = nightScreen(render, () => {
      night = false;
      render();
      window.scrollTo(0, 0);
      root.querySelector<HTMLElement>('.end')?.focus({ preventScroll: true });
    }, () => (ended = day()));
    if (!view.isConnected) root.replaceChildren(h('main', null, view));
  } else {
    if (!page.isConnected) root.replaceChildren(page);
    const now = day();
    const past = before();
    const when = past && (past.day === add(now, -1) ? 'Yesterday' : `On ${nice(past.day, { weekday: 'long' })}`);
    top.replaceChildren(
      h('h1', null, nice(now, { weekday: 'long' })),
      h('p', { class: 'soft' }, nice(now, { month: 'long', day: 'numeric' })),
      ...(past ? [h('div', { class: 'past' }, h('p', { class: 'small soft' }, `${when} you learned`), h('p', { class: 'why' }, past.text))] : []),
    );
    wrong.textContent = problem.text || state.error;
    page.classList.toggle('opening', !(ready.tasks && ready.notes && state.loaded) && !wrong.textContent);
    refreshThings();
    const open = openHabits();
    habits.replaceChildren(
      h('h2', null, open.every(isHabit) ? 'Habits' : 'Habits and goals'),
      open.length ? h('ul', null, open.map(habit)) : h('p', { class: 'soft' }, 'None yet. Add one in Today and it shows up here.'),
    );
    const late = isEvening() && ended !== now && !learned();
    first.replaceChildren(...(late ? [endCard()] : []));
    last.replaceChildren(...(late ? [] : [endCard()]));
  }
  // Redrawing replaces the button that was just pressed, so put the focus back.
  if (label && !focused?.isConnected) root.querySelector<HTMLElement>(`[aria-label="${CSS.escape(label)}"]`)?.focus({ preventScroll: true });
}

export function start(el: HTMLElement) {
  root = el;
  render();
  watchHabits(render);
  watch(render);
  let shown = day();
  let evening = isEvening();
  const roll = () => {
    if (day() === shown && isEvening() === evening) return;
    if (day() !== shown) watchTasks();
    shown = day();
    evening = isEvening();
    if (!sheet().open) render();
  };
  setInterval(roll, 30_000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) quietly(saveNight());
    else roll();
  });
}
