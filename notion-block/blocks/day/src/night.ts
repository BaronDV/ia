/** The look back at the end of the day: one question at a time, and only the ones that apply. */
import { isHabit, type Resolution } from '../../today/src/calc';
import { entriesOf, state } from '../../today/src/data';
import { add, monday, nice } from '../../today/src/dates';
import { h } from '../../today/src/dom';
import { byId } from '../../today/src/ui';
import { habit, openHabits, quietly, weekDots } from './app';
import { DONE, GONE, OPEN, day, learned, moveTo, notes, saveLearned, setStatus, tasks, things, unfinished, type Task } from './data';

type Step = 'learned' | 'habits' | 'things' | 'end';
/** Decided when it opens, so nothing disappears from a question while you answer it. */
let steps: Step[] = [];
let asked = { day: '', habits: [] as string[], things: [] as string[] };
let at = 0;
let view: { at: number; el: HTMLElement; refresh?: () => void } | null = null;
/** What has been typed. Closing and opening again keeps it. */
let draft: string | null = null;

const didToday = (r: Resolution) => entriesOf(r.id).some((e) => e.day === day());

export function openNight() {
  asked = {
    day: day(),
    habits: openHabits().filter((r) => isHabit(r) && !didToday(r)).map((r) => r.id),
    things: unfinished().map((t) => t.id),
  };
  steps = ['learned', ...(asked.habits.length ? (['habits'] as const) : []), ...(asked.things.length ? (['things'] as const) : []), 'end'];
  at = 0;
  view = null;
}
/** Saves what was typed. If that fails, the words stay here for the next try. */
export async function saveNight() {
  const sent = draft;
  if (sent === null) return;
  await saveLearned(sent.trim());
  if (draft === sent) draft = null;
}
export const closeNight = () => void (view = null);

/** Done, tomorrow or let go. A second tap on the same one changes your mind. */
function choices(t: Task) {
  const tomorrow = add(day(), 1);
  const options: [label: string, on: boolean, run: () => Promise<unknown>][] = [
    ['Done', t.status === DONE && t.due === day(), () => setStatus(t, DONE)],
    ['Tomorrow', t.due === tomorrow, () => moveTo(t, tomorrow)],
    ['Let go', t.status === GONE, () => setStatus(t, GONE)],
  ];
  return h(
    'div',
    { class: 'chips', role: 'group', 'aria-label': t.name },
    options.map(([label, on, run]) =>
      h(
        'button',
        {
          type: 'button',
          'aria-pressed': String(on),
          'aria-label': `${label}: ${t.name}`,
          onclick: () => {
            if (on) return quietly(moveTo(t, day()));
            // Done and Let go count for today, even after Tomorrow was tapped.
            if (t.due !== day() && label !== 'Tomorrow') quietly(moveTo(t, day()));
            quietly(run());
          },
        },
        label,
      ),
    ),
  );
}

function summary() {
  const done = things().filter((t) => t.status === DONE);
  const kept = openHabits().filter(didToday);
  const note = draft?.trim() || learned()?.text;
  const next = tasks.rows().filter((t) => t.due === add(day(), 1) && t.status === OPEN);
  const mon = monday(day());
  const days = new Set(notes.rows().map((n) => n.day).filter((d) => d >= mon && d <= day()));
  const line = (label: string, ...value: string[]) => h('section', null, h('h2', null, label), ...value.map((v) => h('p', { class: 'answer' }, v)));
  return [
    done.length > 0 && line('You finished', ...done.map((t) => t.name)),
    kept.length > 0 && line('You kept up', ...kept.map((r) => r.name)),
    note && line('You learned', note),
    next.length > 0 && line('Waiting for tomorrow', ...next.map((t) => t.name)),
    days.size > 0 && h('section', { class: 'mine' }, h('h2', null, 'Days you wrote something'), weekDots(days, `${days.size} of 7 days this week`)),
    !done.length && !kept.length && !note && h('p', { class: 'answer' }, 'Nothing ticked off today, and that’s fine. Tomorrow starts fresh.'),
  ];
}

export function nightScreen(render: () => void, leave: () => void, finish: () => void) {
  // The day changed while this was left open.
  if (asked.day !== day()) openNight();
  if (view?.at === at) {
    view.refresh?.();
    return view.el;
  }
  const step = steps[at]!;
  const go = (to: number) => {
    if (step === 'learned') quietly(saveNight());
    byId('toast').hidePopover(); // it belongs to the last question
    at = to;
    if (steps[at] === 'end') finish();
    render();
    window.scrollTo(0, 0);
    document.getElementById('ask')?.focus({ preventScroll: true });
  };
  const quit = () => {
    quietly(saveNight());
    closeNight();
    leave();
  };
  const next = h('button', { type: 'button', class: 'pill strong', onclick: () => (step === 'end' ? quit() : go(at + 1)) }, step === 'end' ? 'Good night' : 'Next');
  const frame = (heading: string, ...content: Parameters<typeof h>[2][]) =>
    h(
      'div',
      { class: 'plan' },
      h('div', { class: 'bar' }, at > 0 ? h('button', { type: 'button', onclick: () => go(at - 1) }, 'Back') : h('span', null), h('button', { type: 'button', onclick: quit }, 'Close')),
      h('div', { class: 'line', role: 'img', 'aria-label': `Step ${at + 1} of ${steps.length}` }, h('b', { style: `width:${((at + 1) / steps.length) * 100}%;--from:${(at / steps.length) * 100}%` })),
      h('div', { class: 'stack step' }, h('h1', { id: 'ask', tabindex: '-1' }, heading), ...content, h('div', null, next)),
    );

  let el: HTMLElement;
  let refresh: (() => void) | undefined;
  if (step === 'learned') {
    const answer = h('textarea', { class: 'answer', rows: 3, maxlength: 1000, 'aria-labelledby': 'ask' });
    answer.value = draft ?? learned()?.text ?? '';
    const label = () => (next.textContent = answer.value.trim() ? 'Next' : 'Skip');
    answer.addEventListener('input', () => {
      draft = answer.value;
      label();
    });
    label();
    el = frame('What did you learn today?', h('p', { class: 'soft' }, 'One idea, in your own words. It goes into your notes.'), answer);
  } else if (step === 'habits') {
    const rows = h('ul', null);
    refresh = () => rows.replaceChildren(...state.resolutions.filter((r) => asked.habits.includes(r.id)).map(habit));
    refresh();
    el = frame(asked.habits.length === 1 ? 'Did you do this today?' : 'Did you do any of these?', rows);
  } else if (step === 'things') {
    const rows = h('ul', { class: 'sort' });
    refresh = () =>
      rows.replaceChildren(
        ...asked.things
          .map(tasks.find)
          .filter((t): t is Task => !!t)
          .map((t) => h('li', null, h('p', null, t.name), choices(t))),
      );
    refresh();
    el = frame(asked.things.length === 1 ? 'What about this one?' : 'What about these?', rows);
  } else {
    const body = h('div', { class: 'stack' });
    refresh = () => body.replaceChildren(...summary().filter((part): part is HTMLElement => !!part));
    refresh();
    el = frame(`That’s ${nice(day(), { weekday: 'long' })}.`, body);
  }
  view = { at, el, refresh };
  return el;
}
