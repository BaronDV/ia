/** Tasks: type one, tick it, give it a day, or say you're waiting on someone. */
import { add, lateDay, nice } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { close, field, message, openSheet, toast, valid } from '../../today/src/ui';
import { quietly } from './app';
import { addTask, changeTask, openRow, tasks } from './data';
import { GONE, OPEN, TICKED, WAITING, grouped, whenDue, type Group, type Task } from './rules';

/* ---------- Which day ---------- */
/** Today, Tomorrow, another day, or none. The last chip is for what depends on someone else. */
function picker(due: string, waits: boolean) {
  const pick = { due, waits };
  const other = h('input', { type: 'date', 'aria-label': 'Another day' });
  const name = h('span', null);
  const chips = ([['Today', () => lateDay()], ['Tomorrow', () => add(lateDay(), 1)], ['No day', () => '']] as [string, () => string][]).map(([label, day]) => {
    const chip = h('button', { type: 'button', onclick: () => set({ due: day() }) }, label);
    return { chip, day };
  });
  const wait = h('button', { type: 'button', onclick: () => set(pick.waits ? { waits: false } : { waits: true, due: pick.due === lateDay() ? '' : pick.due }) }, 'Waiting on someone');
  other.addEventListener('change', () => set({ due: other.value }));
  function set(values: Partial<typeof pick>) {
    Object.assign(pick, values);
    const one = chips.find((c) => c.day() === pick.due);
    for (const c of chips) c.chip.setAttribute('aria-pressed', String(c === one));
    other.value = pick.due;
    other.parentElement?.classList.toggle('on', !one);
    name.textContent = one ? 'Another day' : nice(pick.due, { weekday: 'short', month: 'short', day: 'numeric' });
    wait.setAttribute('aria-pressed', String(pick.waits));
  }
  const el = h('div', { class: 'chips which', role: 'group', 'aria-label': 'When' }, chips[0]!.chip, chips[1]!.chip, h('span', { class: 'another' }, name, other), chips[2]!.chip, wait);
  set({});
  return { el, pick, set };
}

/* ---------- Adding ---------- */
/** Stays in place while everything around it changes, so typing is never interrupted. */
const input = h('input', { id: 'next-task', autocomplete: 'off', maxlength: 200, enterkeyhint: 'done', placeholder: 'Add a task', 'aria-label': 'Add a task' });
const plus = h('button', { type: 'button', class: 'log', 'aria-label': 'Add it', hidden: true, onclick: () => addTyped() }, icon('plus'));
const when = picker(lateDay(), false);
const adder = h('div', { class: 'adder' }, h('div', { class: 'typing' }, input, plus), when.el);
const typing = () => (plus.hidden = when.el.hidden = !input.value.trim());
typing();
input.addEventListener('input', typing);
input.addEventListener('keydown', (e) => e.key === 'Enter' && !e.isComposing && addTyped());
function addTyped() {
  const name = input.value.trim();
  if (!name) return;
  const { due, waits } = when.pick;
  input.value = '';
  when.set({ due: lateDay(), waits: false });
  typing();
  addTask(name, due, waits ? WAITING : OPEN).catch((error) => {
    // Give the words back, unless the next one is already being typed.
    if (!input.value) input.value = name;
    typing();
    toast(message(error));
  });
  input.focus();
}

/* ---------- One task ---------- */
/** What was just ticked, so only that circle moves. */
let ticked = { id: '', at: 0 };
function tick(t: Task) {
  ticked = { id: t.id, at: Date.now() };
  quietly(changeTask(t, { status: t.status === TICKED ? (t.was ?? OPEN) : TICKED }));
}
function taskSheet(t: Task) {
  const name = h('input', { id: 'task', value: t.name, required: true, maxlength: 200, autocomplete: 'off' });
  const day = picker(t.due, t.status === WAITING);
  const save = openSheet(
    'Change this task',
    {
      label: 'Save',
      run() {
        name.value = name.value.trim();
        if (!valid(name)) return;
        close();
        const status = day.pick.waits ? WAITING : t.status === WAITING ? OPEN : t.status;
        quietly(changeTask(t, { name: name.value, due: day.pick.due, status }));
      },
    },
    field('What it is', name),
    day.el,
    h(
      'div',
      { class: 'acts' },
      h('button', { type: 'button', class: 'pill', onclick: () => void openRow('tasks', t.id).catch((error) => toast(message(error))) }, 'Open in Notion'),
      h(
        'button',
        {
          type: 'button',
          class: 'quiet',
          onclick() {
            close();
            quietly(changeTask(t, { status: GONE }));
            toast('Removed', 'Undo', () => quietly(changeTask({ ...t, status: GONE }, { status: t.status || OPEN })));
          },
        },
        'Remove',
      ),
    ),
  );
  name.addEventListener('keydown', (e) => e.key === 'Enter' && save?.click());
}
function row(t: Task) {
  const done = t.status === TICKED;
  const fresh = ticked.id === t.id && Date.now() - ticked.at < 400;
  const day = whenDue(t.due, lateDay());
  return h(
    'li',
    { class: `task${done ? ' over' : ''}` },
    h('button', { type: 'button', class: `tick${done ? ' done' : ''}${fresh ? ' fresh' : ''}`, 'aria-label': `${t.name}: done`, 'aria-pressed': String(done), onclick: () => tick(t) }, h('i', null, done && icon('tick'))),
    h('button', { type: 'button', class: 'name', 'aria-label': `Change ${t.name}`, onclick: () => taskSheet(t) }, h('span', null, t.name), day && h('small', null, day)),
  );
}

/* ---------- All of them ---------- */
const NAMES: Record<Group, string> = { today: 'Today', soon: 'Next 7 days', waiting: 'Waiting on', later: 'Later' };
const SHOWN = 5;
let whole = false;
const count = h('p', { class: 'soft' });
const lists = h('div', { class: 'lists' });
export const taskList = h('section', { class: 'block tasks' }, h('div', { class: 'head' }, h('h2', null, 'Tasks'), count), adder, lists);
export const forToday = () => grouped(tasks(), lateDay()).today.filter((t) => t.status !== TICKED).length;

export function refreshTasks(change: () => void) {
  const all = grouped(tasks(), lateDay());
  const done = all.today.filter((t) => t.status === TICKED).length;
  count.textContent = !all.today.length ? '' : done === all.today.length ? 'All done today' : `${done} of ${all.today.length} done today`;
  lists.replaceChildren(
    ...(Object.keys(NAMES) as Group[])
      .filter((group) => all[group].length)
      .map((group) => {
        const some = group === 'later' && !whole ? all.later.slice(0, SHOWN) : all[group];
        const more = all[group].length - some.length;
        return h(
          'div',
          null,
          h('h3', null, NAMES[group]),
          h('ul', null, some.map(row)),
          more > 0 && h('button', { type: 'button', class: 'quiet', onclick: () => ((whole = true), change()) }, `Show ${more} more`),
        );
      }),
  );
  if (!lists.childElementCount) lists.append(h('p', { class: 'soft' }, 'Nothing here yet. Write down the first thing on your mind.'));
}
