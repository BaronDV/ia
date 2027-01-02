/** The next step of a goal: asking for it, changing it, and ticking it. */
import { add, diff, monday, nice, today } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { close, field, message, openSheet, removeButton, toast, valid } from '../../today/src/ui';
import { addStep, bringBack, changeStep, finishStep, removeStep, steps, world } from './data';
import { main, next, type Screen } from './flow';
import { ideas, nextStep, progress, type Goal, type Step } from './goals';

export const quietly = (save: Promise<unknown>) => void save.catch((error) => toast(message(error)));
/** The Sunday this week ends. On a Sunday, the week ahead. */
export const sunday = () => add(monday(add(today(), 1)), 6);
/** "From Monday" when it slipped, then "Tomorrow", a weekday, and a date. */
export function whenDue(due: string) {
  if (!due) return '';
  const days = diff(due, today());
  if (days < 0) return `From ${days === -1 ? 'yesterday' : nice(due, days > -7 ? { weekday: 'long' } : undefined)}`;
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : nice(due, days < 8 ? { weekday: 'long' } : undefined);
}
/** When to do it. The whole last chip opens the calendar, because a block can't open it from code. */
export function dayChips(due: string) {
  const pick = { due };
  const other = h('input', { type: 'date', 'aria-label': 'Another day' });
  const name = h('span', null);
  const chips = ([['Today', today], ['Tomorrow', () => add(today(), 1)], ['By Sunday', sunday]] as [string, () => string][]).map(([label, day]) => ({ chip: h('button', { type: 'button', onclick: () => set(day()) }, label), day }));
  function set(value: string) {
    pick.due = value;
    const one = chips.find((c) => c.day() === value);
    for (const c of chips) c.chip.setAttribute('aria-pressed', String(c === one));
    other.value = value;
    other.parentElement?.classList.toggle('on', !one && !!value);
    name.textContent = one || !value ? 'Another day' : nice(value, { weekday: 'short', month: 'short', day: 'numeric' });
  }
  other.addEventListener('change', () => set(other.value));
  const el = h('div', { class: 'chips which', role: 'group', 'aria-label': 'When' }, chips.map((c) => c.chip), h('span', { class: 'another' }, name, other));
  set(due);
  return { el, pick };
}
/** Something to start from. Tapping one writes it down, to keep or to change. */
function ideaChips(goal: Goal, into: HTMLTextAreaElement | HTMLInputElement, changed = () => {}) {
  const all = ideas(goal, steps(), progress(goal, world()).behind);
  return h('div', { class: 'chips ideas', role: 'group', 'aria-label': 'Ideas' }, all.map((idea) => h('button', { type: 'button', onclick: () => ((into.value = idea), changed(), into.focus({ preventScroll: true })) }, idea)));
}

/** Asks for the next step, as one of the questions. Going back changes the same step. */
export function askStep(goal: Goal, above: string, when?: () => boolean): Screen {
  let made: Promise<string> | null = null;
  let last = { name: '', due: '' };
  return {
    when: () => (when ? when() : !!made || !nextStep(steps(), goal.id)),
    show() {
      const existing = made ? null : nextStep(steps(), goal.id);
      const what = h('textarea', { class: 'answer', rows: 2, maxlength: 200, 'aria-label': 'The next small step' });
      what.value = last.name || existing?.name || '';
      const day = dayChips(last.due || existing?.due || sunday());
      const go = main('', next);
      const label = () => (go.textContent = what.value.trim() ? 'Next' : 'Skip');
      what.addEventListener('input', label);
      label();
      return {
        above,
        heading: goal.name,
        body: [goal.why && h('p', { class: 'why quote' }, goal.why), h('label', null, 'What’s the next small step?', what), ideaChips(goal, what, label), h('div', { class: 'field' }, h('p', { class: 'small soft' }, 'When?'), day.el)],
        buttons: [go],
        keep() {
          const values = { name: what.value.trim(), due: day.pick.due };
          if (!values.name || (values.name === last.name && values.due === last.due)) return;
          last = values;
          if (existing) return quietly(changeStep(existing, values));
          if (!made) quietly((made = addStep({ ...values, goal: goal.id })));
          else quietly(made.then((id) => changeStep(steps().find((s) => s.id === id)!, values)));
        },
      };
    },
  };
}

/** Writes one step, or changes it. */
export function stepSheet(goal: Goal, step: Step | null, heading = step ? 'Change this step' : 'The next small step') {
  const what = h('input', { id: 'step', maxlength: 200, required: true, autocomplete: 'off', value: step?.name });
  const day = dayChips(step ? step.due : sunday());
  const act = openSheet(
    heading,
    {
      label: 'Save',
      run() {
        what.value = what.value.trim();
        if (!valid(what)) return;
        close();
        const values = { name: what.value, due: day.pick.due };
        quietly(step ? changeStep(step, values) : addStep({ ...values, goal: goal.id }));
      },
    },
    h('p', { class: 'soft' }, goal.name),
    field('What is it?', what),
    !step && ideaChips(goal, what),
    h('div', { class: 'field' }, h('p', { class: 'small soft' }, 'When?'), day.el),
    step &&
      h('div', null, removeButton('Remove this step', 'Tap again to remove it', async () => {
        close();
        toast('Removed', 'Undo', () => quietly(bringBack(step.id)));
        await removeStep(step.id);
      })),
  );
  what.addEventListener('keydown', (e) => e.key === 'Enter' && act?.click());
  if (!step) what.focus({ preventScroll: true });
}

/** What was just ticked, so only that circle moves. */
let fresh = { id: '', at: 0 };
export function tickMark(id: string, name: string, done: boolean, run: () => void) {
  const moved = fresh.id === id && Date.now() - fresh.at < 400;
  const press = () => {
    fresh = { id, at: Date.now() };
    run();
  };
  return h('button', { type: 'button', class: `tick${done ? ' done' : ''}${moved ? ' fresh' : ''}`, 'aria-label': `${name}: done`, 'aria-pressed': String(done), onclick: press }, h('i', null, done && icon('tick')));
}
/** Ticks a step. When it was the last one, it asks for the next. */
export function tickStep(goal: Goal | undefined, step: Step) {
  quietly(finishStep(step, !step.done));
  if (!step.done && goal && !nextStep(steps(), goal.id)) stepSheet(goal, null, 'Done! What’s next?');
}
