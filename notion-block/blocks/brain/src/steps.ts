/** What opens from the dashboard: sort, review and the look back. One question at a time. */
import { lateDay, nice } from '../../today/src/dates';
import { h } from '../../today/src/dom';
import { byId, choice, message, toast } from '../../today/src/ui';
import { quietly, render } from './app';
import { answer, courses, findNote, letGo, notes, openNote, putBack, saveLog, sortNote, state } from './data';
import { GONE, TYPES, due, guess, logName, logOf, madeOn, readLog, thisWeek, unsorted, type Log, type Note } from './rules';

type Kid = Parameters<typeof h>[2];
type Ask = { heading: string; above?: string; body: Kid[]; buttons: Kid[]; /** Saves what was typed, whenever you leave. */ keep?: () => void };
export type Step = { when?: () => boolean; show: () => Ask };

let flow: { steps: Step[]; at: number } | null = null;
let view: { el: HTMLElement; keep?: () => void } | null = null;
/** Ones you didn't know just now. They stay due in Notion, and aren't asked again until the app is opened again. */
export const later = new Set<string>();
const MOST = 10;

/* ---------- Moving around ---------- */
function show() {
  byId('toast').hidePopover(); // it belongs to the last screen
  view = null;
  render();
  window.scrollTo(0, 0);
  document.getElementById('ask')?.focus({ preventScroll: true });
}
/** Starts these steps. Gives a way to tell whether they are still on screen. */
export function begin(...steps: Step[]) {
  const mine = { steps, at: 0 };
  flow = mine;
  if (steps[0]?.when?.() === false) next();
  else show();
  return () => flow === mine;
}
export const keepTyped = () => view?.keep?.();
export function leave() {
  keepTyped();
  byId('toast').hidePopover();
  flow = view = null;
  render();
  window.scrollTo(0, 0);
  document.querySelector<HTMLElement>('.end, #next-task')?.focus({ preventScroll: true });
}
function step(by: 1 | -1) {
  keepTyped();
  let to = flow!.at + by;
  while (flow!.steps[to]?.when?.() === false) to += by;
  if (to < 0) return;
  if (to >= flow!.steps.length) return leave();
  flow!.at = to;
  show();
}
export const next = () => step(1);

/** The step on screen, or nothing. It is built once, so new data never disturbs what you're typing. */
export function stepScreen() {
  if (!flow) return null;
  if (view) return view.el;
  const { steps, at } = flow;
  const ask = steps[at]!.show();
  const back = steps.slice(0, at).some((s) => s.when?.() !== false);
  const el = h(
    'div',
    { class: 'plan' },
    h('div', { class: 'bar' }, back ? h('button', { type: 'button', onclick: () => step(-1) }, 'Back') : h('span', null), h('button', { type: 'button', onclick: leave }, 'Close')),
    h('div', { class: 'line', role: 'img', 'aria-label': `Step ${at + 1} of ${steps.length}` }, h('b', { style: `width:${((at + 1) / steps.length) * 100}%;--from:${(at / steps.length) * 100}%` })),
    h(
      'div',
      { class: 'stack step' },
      h('div', { class: 'asked' }, ask.above && h('p', { class: 'soft' }, ask.above), h('h1', { id: 'ask', tabindex: '-1', class: ask.heading.length > 60 && 'long' }, ask.heading)),
      ...ask.body,
      ask.buttons.length > 0 && h('div', { class: 'acts' }, ...ask.buttons),
    ),
  );
  view = { el, keep: ask.keep };
  return el;
}

/* ---------- Pieces ---------- */
export const main = (label: string, onclick: () => void) => h('button', { type: 'button', class: 'pill strong', onclick }, label);
export const other = (label: string, onclick: () => void) => h('button', { type: 'button', class: 'pill', onclick }, label);
export const quiet = (label: string, onclick: () => void) => h('button', { type: 'button', class: 'quiet', onclick }, label);
export const open = (n: Note) => void openNote(n).catch((error) => toast(message(error)));
export const hint = (text: string) => h('p', { class: 'soft' }, text);
export const box = (label: string, value: string, attributes = {}) => {
  const el = h('textarea', { class: 'answer', rows: 2, maxlength: 1500, 'aria-label': label, ...attributes });
  el.value = value;
  return el;
};
export const end = (heading: () => string, ...body: (() => Kid)[]): Step => ({ show: () => ({ heading: heading(), body: body.map((part) => part()), buttons: [main('Done', leave)] }) });
export const from = (n: Note) => [courses().find((c) => n.courses.includes(c.id))?.name ?? n.source, nice(madeOn(n), { month: 'short', day: 'numeric' })].filter(Boolean).join(', ');
export const many = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;
/* ---------- Sort ---------- */
const MEANS: Record<string, string> = {
  Concept: 'One idea worth remembering. It comes back for review.',
  Session: 'Notes from a class.',
  'How-to': 'Steps to follow again.',
  Reference: 'Something to look up.',
  Idea: 'A thought to come back to.',
  Reflection: 'How something went.',
};
function sortStep(id: string): Step {
  return {
    when: () => !!findNote(id) && findNote(id)!.status !== GONE,
    show() {
      const n = findNote(id)!;
      const drop = () => {
        quietly(letGo(n));
        next();
        toast('Archived', 'Undo', () => quietly(putBack(n)));
      };
      if (!n.name) return { above: from(n), heading: 'This one has no title', body: [hint('It may be a page you opened by accident.')], buttons: [main('Archive it', drop), other('Open note', () => open(n)), quiet('Leave it', next)] };
      const picked = new Set(guess(n, state.topics, courses()));
      const kind = choice('What is it?', 'kind', TYPES.map((t) => [t, t] as [string, string]), n.type);
      const means = h('p', { class: 'soft', role: 'status' });
      const go = main('Next', () => {
        quietly(sortNote(n, kind.value, [...picked]));
        next();
      }) as HTMLButtonElement;
      const follow = () => {
        means.textContent = MEANS[kind.value] ?? 'Pick the closest one.';
        go.disabled = !kind.value;
      };
      kind.onchange(follow);
      follow();
      return {
        above: from(n),
        heading: n.name,
        body: [
          h('div', { class: 'means' }, kind.el, means),
          h(
            'fieldset',
            null,
            h('legend', null, 'What is it about?'),
            h(
              'div',
              { class: 'chips' },
              state.topics.map((t) => {
                const chip = h('button', { type: 'button', 'aria-pressed': String(picked.has(t.id)), disabled: n.cut }, t.name);
                chip.addEventListener('click', () => {
                  if (!picked.delete(t.id)) picked.add(t.id);
                  chip.setAttribute('aria-pressed', String(picked.has(t.id)));
                });
                return chip;
              }),
            ),
          ),
        ],
        buttons: [go, other('Open note', () => open(n)), quiet('Archive', drop)],
      };
    },
  };
}
export const startSort = (ids = unsorted(notes()).map((n) => n.id)) =>
  begin(
    ...ids.slice(0, MOST).map(sortStep),
    end(
      () => (unsorted(notes()).length ? 'That’s enough for now.' : 'All sorted.'),
      () => hint(unsorted(notes()).length ? `${many(unsorted(notes()).length, 'note')} left for another time.` : 'Everything you wrote has a place.'),
    ),
  );

/* ---------- Remember ---------- */
const known = new Map<string, boolean>();
function rememberStep(card: Note): Step {
  return {
    show() {
      const reply = (knew: boolean) => {
        known.set(card.id, knew);
        if (knew) later.delete(card.id);
        else later.add(card.id);
        quietly(answer(card, knew));
        next();
      };
      const yes = main('Got it', () => reply(true));
      const no = other('Not yet', () => reply(false));
      const above = 'Say it in your head first';
      // Most answers are in the note itself. Some are short enough to show here.
      if (!card.words) return { above, heading: card.name, body: [h('div', null, other('Check the note', () => open(card)))], buttons: [yes, no] };
      const part = h('div', { class: 'stack' });
      const reveal = main('Show answer', () => {
        part.append(h('p', { class: 'answer shown' }, card.words), h('div', null, quiet('Open note', () => open(card))));
        reveal.hidden = true;
        yes.hidden = no.hidden = false;
        yes.focus({ preventScroll: true });
      });
      yes.hidden = no.hidden = true;
      return { above, heading: card.name, body: [part], buttons: [reveal, yes, no] };
    },
  };
}
const dueNow = () => due(notes(), lateDay()).filter((n) => !later.has(n.id)).slice(0, MOST);
export function startRemember() {
  const cards = dueNow();
  known.clear();
  const right = () => cards.filter((c) => known.get(c.id)).length;
  begin(
    ...cards.map(rememberStep),
    end(
      () => (right() === cards.length ? 'You remembered everything.' : `You remembered ${right()} of ${cards.length}.`),
      () => hint(right() === cards.length ? 'They come back later, a bit further apart each time.' : 'The rest come back next time you open this.'),
    ),
  );
}

/* ---------- Sunday ---------- */
/** Looks back on the week this day is in. */
export function startLookBack(today: string) {
  const log: Log = readLog(logOf(notes(), today)?.words ?? '');
  const [that, following] = today === lateDay() ? ['this', 'next'] : ['last', 'this'];
  const week = () => thisWeek(notes(), today);
  const question = (key: 'stuck' | 'mistake' | 'goal', heading: string, note: string): Step => ({
    show() {
      const el = box(heading, log[key], { rows: 3 });
      const go = main('', next);
      const label = () => (go.textContent = el.value.trim() ? 'Next' : 'Skip');
      el.addEventListener('input', label);
      label();
      return {
        heading,
        body: [hint(note), el],
        buttons: [go],
        keep() {
          const value = el.value.trim();
          if (value === log[key]) return;
          log[key] = value;
          log.learned = week().slice(0, 20).map((n) => `• ${n.name}`).join('\n');
          quietly(saveLog(log, today));
        },
      };
    },
  });
  begin(
    {
      show() {
        const all = week();
        return {
          heading: all.length ? `You wrote down ${many(all.length, 'thing')} ${that} week.` : 'A quiet week.',
          body: [all.length ? h('ul', { class: 'wrote' }, all.slice(0, 20).map((n) => h('li', null, n.name))) : hint('That happens. One goal is enough to start again.')],
          buttons: [main('Next', next)],
        };
      },
    },
    question('stuck', 'What got you stuck?', 'It joins the questions to bring in your hub.'),
    question('mistake', 'What mistake taught you something?', 'Write the rule you take from it.'),
    question('goal', `What’s your one goal for ${following} week?`, 'You’ll see it here every day.'),
    end(
      () => 'Your week is closed.',
      () => (later.add(logName(today)), log.goal ? h('section', null, h('h2', null, `${following === 'next' ? 'Next' : 'This'} week`), h('p', { class: 'answer' }, log.goal)) : hint('See you next week.')),
    ),
  );
}
