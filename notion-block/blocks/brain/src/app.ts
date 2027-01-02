/** One page that shows what needs you. Notes are written and read in Notion. */
import { lateDay, nice } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { close, message, openSheet, sheet, toast } from '../../today/src/ui';
import { courses, newNote, notes, openNote, openPlaybook, openRow, opening, playbook, setCourse, state, watch } from './data';
import { DONE, NOW, deadlines, due, goal, goalSet, toClose, unsorted, whenDue, type Course } from './rules';
import { keepTyped, later, many, startLookBack, startRemember, startSort, stepScreen } from './steps';
import { forToday, refreshTasks, taskList } from './tasks';

let root: HTMLElement;
/** Saves in the background. What's on screen has already changed, and goes back if this fails. */
export const quietly = (save: Promise<unknown>) => void save.catch((error) => toast(message(error)));

/* ---------- A new note ---------- */
/** Written in Notion. If Notion won't open it from here, it still waits in the inbox. */
let making = false;
async function startNote(course?: Course) {
  if (making) return;
  making = true;
  render();
  try {
    const id = await newNote(course);
    const go = () => openNote({ id });
    await go().catch(() => toast('Your note is ready', 'Open', () => quietly(go())));
  } catch (error) {
    toast(message(error));
  } finally {
    making = false;
    render();
  }
}

/* ---------- The top ---------- */
const sentence = new Intl.ListFormat('en', { type: 'conjunction' });
const ideas = () => due(notes(), lateDay()).filter((n) => !later.has(n.id)).length;
function top() {
  const today = lateDay();
  const counts: [number, string, string][] = [[forToday(), 'task', 'today'], [ideas(), 'idea', 'to review'], [unsorted(notes()).length, 'note', 'to sort']];
  const needs = counts.filter(([n]) => n).map(([n, one, what]) => `${many(n, one)} ${what}`);
  const aim = goalSet(notes(), today) || goal(notes(), today);
  return [
    h('p', { class: 'soft' }, nice(today, { weekday: 'long', month: 'long', day: 'numeric' })),
    h('h1', null, 'Second Brain'),
    h('p', { class: 'needs', role: 'status' }, needs.length ? `${sentence.format(needs)}.` : 'Nothing needs you right now.'),
    h('div', null, h('button', { type: 'button', class: 'pill strong', disabled: making, onclick: () => void startNote() }, 'New note')),
    aim && h('div', { class: 'aim' }, h('p', { class: 'small soft' }, goalSet(notes(), today) ? 'Next week’s goal' : 'This week’s goal'), h('p', { class: 'why pre' }, aim)),
  ];
}

/* ---------- What opens from here ---------- */
function cards() {
  const today = lateDay();
  const [review, sort, back] = [ideas(), unsorted(notes()).length, toClose(notes(), today, later)];
  const all: [string, string, () => void][] = [];
  if (back) all.push([`Look back on ${back === today ? 'your' : 'last'} week`, 'A few short questions, and one goal', () => startLookBack(back)]);
  if (review) all.push([`Review ${many(review, 'idea')}`, 'See if you still know it before you look', startRemember]);
  if (sort) all.push([`Sort ${many(sort, 'note')}`, 'Tap what it is and what it’s about', () => startSort()]);
  return all.map(([name, note, run], i) => h('button', { type: 'button', class: `end ${i ? '' : 'ready'}`, onclick: run }, h('span', null, name), h('span', { class: 'soft' }, note)));
}

/* ---------- Studying and deadlines ---------- */
let study = false;
const inNotion = (open: () => Promise<void>, label = 'Open in Notion') => h('button', { type: 'button', class: 'pill', onclick: () => quietly(open()) }, label);
function courseSheet(c: Course) {
  openSheet(
    c.name,
    null,
    c.type && h('p', { class: 'soft' }, c.type),
    h('div', { class: 'acts' }, h('button', { type: 'button', class: 'pill strong', onclick: () => (close(), void startNote(c)) }, 'New note'), inNotion(() => openRow('courses', c.id))),
    h(
      'div',
      null,
      h(
        'button',
        {
          type: 'button',
          class: 'quiet',
          onclick() {
            close();
            quietly(setCourse(c, DONE));
            toast('Marked as complete', 'Undo', () => quietly(setCourse({ ...c, status: DONE }, NOW)));
          },
        },
        'Mark as complete',
      ),
    ),
  );
}
function studying() {
  const mine = courses().filter((c) => c.status === NOW);
  if (!mine.length && !study) return null;
  return h(
    'section',
    { class: 'block' },
    h('h2', null, 'Studying'),
    mine.length > 0 && h('ul', null, mine.map((c) => h('li', null, h('button', { type: 'button', class: 'name', onclick: () => courseSheet(c) }, h('span', null, c.name), c.type && h('small', null, c.type), icon('next'))))),
    study && h('div', null, inNotion(openPlaybook, 'Open the Playbook')),
  );
}
function dates() {
  const all = deadlines(state.projects);
  if (!all.length) return null;
  const today = lateDay();
  return h(
    'section',
    { class: 'block' },
    h('h2', null, 'Deadlines'),
    h('ul', null, all.map((p) => h('li', null, h('button', { type: 'button', class: 'name', onclick: () => quietly(openRow('projects', p.id)) }, h('span', null, p.name), h('small', null, whenDue(p.due, today) || 'Today'), icon('next'))))),
  );
}

/* ---------- The page ---------- */
const wrong = h('p', { class: 'bad', role: 'alert' });
const head = h('header');
const side = h('div', { class: 'side' });
const page = h('main', { class: 'dash' }, wrong, head, taskList, side);

export function render() {
  const steps = stepScreen();
  if (steps) {
    if (!steps.isConnected) root.replaceChildren(h('main', { class: 'stepping' }, steps));
    return;
  }
  const focused = document.activeElement as HTMLElement | null;
  const key = focused?.getAttribute('aria-label') ?? focused?.textContent;
  wrong.textContent = state.problem;
  page.classList.toggle('opening', opening());
  head.replaceChildren(...top().filter((el) => !!el));
  refreshTasks(render);
  side.replaceChildren(...[h('div', { class: 'cards' }, cards()), studying(), dates()].filter((el) => !!el?.childElementCount).map((el) => el!));
  if (!page.isConnected) root.replaceChildren(page);
  // Redrawing replaces the button that was just pressed, so put the focus back.
  if (key && !focused?.isConnected) [...root.querySelectorAll<HTMLElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === key)?.focus({ preventScroll: true });
}

export function start(el: HTMLElement) {
  root = el;
  render();
  watch(render);
  void playbook().then((on) => ((study = on), render()), console.warn);
  let shown = lateDay();
  const roll = () => {
    if (lateDay() === shown) return;
    shown = lateDay();
    if (!sheet().open) render();
  };
  setInterval(roll, 30_000);
  document.addEventListener('visibilitychange', () => (document.hidden ? keepTyped() : roll()));
}
