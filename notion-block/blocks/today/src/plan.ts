/** Planning the year: one question at a time, saved as you go. */
import { savePlan, state, type PlanKey } from './data';
import { today } from './dates';
import { h } from './dom';
import { goalSheet } from './goal';
import { togetherBox, togetherInOrder } from './together';
import { describe, message, toast, tone } from './ui';

type Question = { key: PlanKey; ask: string; label: string; short?: boolean };
type Step = Question | 'intro' | 'goals' | 'together' | 'summary';
const year = () => today().slice(0, 4);

function steps(): Step[] {
  const y = Number(year());
  const pair = state.togetherOn;
  const all: (Step | false)[] = [
    'intro',
    { key: 'proud', ask: `What are you proud of from ${y - 1}?`, label: `Proud of from ${y - 1}` },
    { key: 'leave', ask: `What do you want to leave behind in ${y - 1}?`, label: 'Leaving behind' },
    pair && { key: 'us', ask: `What was your favourite moment together in ${y - 1}?`, label: 'Favourite moment together' },
    { key: 'good', ask: `It’s December 31, ${y}. What made it a good year?`, label: 'A good year' },
    { key: 'word', ask: `One word for your ${y}?`, label: `Word for ${y}`, short: true },
    'goals',
    pair && { key: 'help', ask: 'How can the other one help you keep going?', label: 'How you can help me' },
    pair && 'together',
    'summary',
  ];
  return all.filter((s): s is Step => !!s);
}
const isQuestion = (s: Step): s is Question => typeof s === 'object';
const idOf = (s: Step) => (isQuestion(s) ? s.key : s);

/* ---------- Answers ---------- */
/** What has been typed and not yet saved. */
const draft = new Map<PlanKey, string>();
const answer = (key: PlanKey) => draft.get(key) ?? state.plan?.[key] ?? '';

/** Saves everything that is still waiting. Anything typed meanwhile waits for the next save. */
export async function savePending(done?: true) {
  const sent = new Map(draft);
  if (!sent.size && !done) return;
  await savePlan({ ...Object.fromEntries([...sent].map(([k, v]) => [k, v.trim()])), ...(done && { done }) });
  for (const [key, value] of sent) if (draft.get(key) === value) draft.delete(key);
}
const saveQuietly = () =>
  void savePending().catch((error) => {
    console.error(error);
    toast('Not saved yet. Your answers are still here.', 'Try again', saveQuietly);
  });

/* ---------- Where you are ---------- */
let at = 0;
/** Opened from the summary to change one answer, so the next tap goes back there. */
let single = false;
let view: { at: number; id: string; el: HTMLElement; refresh?: () => void } | null = null;

/** Starts at the beginning, carries on from the first gap, or shows the finished plan. */
export function openPlan() {
  const all = steps();
  const gap = all.findIndex((s) => isQuestion(s) && !answer(s.key));
  at = state.plan?.done || (state.plan && gap < 0) ? all.length - 1 : state.plan ? gap : 0;
  single = false;
  view = null;
}

export function planScreen(leave: () => void, render: () => void) {
  const all = steps();
  // The shared list can load late and add steps. Stay on the same one, wherever it is now.
  const still = view?.at === at ? all.findIndex((s) => idOf(s) === view!.id) : -1;
  if (view && still >= 0) at = view.at = still;
  at = Math.min(at, all.length - 1);
  if (view?.at === at) {
    view.refresh?.();
    return view;
  }
  const go = (to: number, one = false) => {
    saveQuietly();
    at = to;
    single = one;
    render();
    window.scrollTo(0, 0);
    document.getElementById('ask')?.focus({ preventScroll: true });
  };
  const last = all.length - 1;
  const step = all[at]!;
  const next = h('button', { type: 'button', class: 'pill strong', onclick: () => go(single ? steps().length - 1 : at + 1) }, single ? 'Done' : 'Next');
  const quit = () => {
    saveQuietly();
    view = null;
    leave();
  };
  const frame = (heading: string, ...content: Parameters<typeof h>[2][]) =>
    h(
      'div',
      { class: 'plan' },
      h(
        'div',
        { class: 'bar' },
        at > 0 && at < last ? h('button', { type: 'button', onclick: () => go(single ? steps().length - 1 : at - 1) }, 'Back') : h('span', null),
        h('button', { type: 'button', onclick: quit }, 'Close'),
      ),
      h('div', { class: 'line', role: 'img', 'aria-label': `Step ${at + 1} of ${all.length}` }, h('b', { style: `width:${(at / last) * 100}%` })),
      h('div', { class: 'stack' }, h('h1', { id: 'ask', tabindex: '-1' }, heading), ...content),
    );

  let el: HTMLElement;
  let refresh: (() => void) | undefined;
  if (step === 'intro') {
    next.textContent = 'Start';
    el = frame(
      `Plan your ${year()}`,
      h('p', { class: 'lead' }, state.togetherOn ? 'A few questions about last year, this year and the two of you. Answer on your own phones, then tell each other what you wrote.' : 'A few questions about last year and this one.'),
      h('p', { class: 'soft' }, 'Your answers save as you go. Skip any you like.'),
      h('div', null, next),
    );
  } else if (isQuestion(step)) {
    const input = step.short ? h('input', { id: 'answer', class: 'big', maxlength: 24, autocomplete: 'off', 'aria-labelledby': 'ask' }) : h('textarea', { id: 'answer', class: 'answer', rows: 3, 'aria-labelledby': 'ask' });
    input.value = answer(step.key);
    const label = () => !single && (next.textContent = input.value.trim() ? 'Next' : 'Skip');
    input.addEventListener('input', () => {
      draft.set(step.key, input.value);
      label();
    });
    if (step.short) input.addEventListener('keydown', (e) => (e as KeyboardEvent).key === 'Enter' && next.click());
    label();
    el = frame(step.ask, input, h('div', null, next));
  } else if (step === 'goals') {
    const list = h('ul', null);
    refresh = () => {
      list.hidden = !state.goals.length;
      list.replaceChildren(
        ...state.goals.map((r) => h('li', { class: tone(r) }, h('button', { type: 'button', class: 'name', onclick: () => goalSheet(r) }, h('span', null, h('i', { class: 'mark' }), r.name), h('span', { class: 'soft' }, describe(r))))),
      );
    };
    refresh();
    el = frame(
      'What do you want to stick to?',
      h('p', { class: 'soft' }, state.goals.length ? 'Two or three is plenty. Tap one to change it.' : 'Two or three is plenty.'),
      list,
      h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => goalSheet(null) }, 'Add a resolution')),
      h('div', null, next),
    );
  } else if (step === 'together') {
    const box = togetherBox();
    refresh = box.refresh;
    el = frame(`What do you want to do together in ${year()}?`, h('p', { class: 'soft' }, 'You share this list. Add to it from either phone.'), box.el, h('div', null, next));
  } else {
    const word = h('h1', { id: 'ask', tabindex: '-1' });
    const body = h('div', { class: 'stack' });
    const problem = h('p', { class: 'bad', role: 'alert' });
    refresh = () => {
      word.textContent = answer('word') || `Your ${year()}`;
      const part = (label: string, to: Step, ...content: Parameters<typeof h>[2][]) =>
        h('section', null, h('h2', null, h('button', { type: 'button', onclick: () => go(steps().findIndex((s) => s === to || (isQuestion(s) && isQuestion(to) && s.key === to.key)), true) }, label)), ...content);
      body.replaceChildren(
        ...steps().flatMap((s) => {
          if (isQuestion(s)) return [part(s.label, s, h('p', { class: answer(s.key) ? 'why' : 'soft' }, answer(s.key) || 'Not answered'))];
          if (s === 'goals') return [part('Resolutions', s, state.goals.length ? state.goals.map((r) => h('p', { class: 'why' }, `${r.name}, ${describe(r)}`)) : h('p', { class: 'soft' }, 'None yet'))];
          if (s === 'together') return [part('Together', s, state.together.length ? togetherInOrder().map((t) => h('p', { class: 'why' }, t.name)) : h('p', { class: 'soft' }, 'Nothing yet'))];
          return [];
        }),
      );
    };
    const finished = !!state.plan?.done;
    const start = h('button', { type: 'button', class: 'pill strong' }, finished ? 'Done' : 'Start the year');
    start.addEventListener('click', async () => {
      start.disabled = true;
      problem.textContent = '';
      try {
        await savePending(true);
        quit();
      } catch (error) {
        problem.textContent = message(error);
      } finally {
        start.disabled = false;
      }
    });
    refresh();
    el = frame('', h('p', { class: 'soft' }, 'Tap a heading to change your answer.'), body, problem, h('div', null, start));
    el.querySelector('#ask')!.replaceWith(word);
  }
  view = { at, id: idOf(step), el, refresh };
  return view;
}
