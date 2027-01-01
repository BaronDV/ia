/** The steps behind Next: sort, remember, explain and Sunday. One question at a time. */
import { lateDay, nice } from '../../today/src/dates';
import { h } from '../../today/src/dom';
import { byId, choice, message, toast } from '../../today/src/ui';
import { quietly, render } from './app';
import { answer, courses, explainNote, findNote, letGo, makeCard, notes, openNote, putBack, saveLog, sortNote, state } from './data';
import { CONCEPT, GONE, TYPES, WAITS, due, dueOn, explained, guess, logName, logOf, madeOn, readLog, thisWeek, toExplain, unsorted, when, type Log, type Note } from './rules';

type Kid = Parameters<typeof h>[2];
type Ask = { heading: string; above?: string; body: Kid[]; buttons: Kid[]; /** Saves what was typed, whenever you leave. */ keep?: () => void };
type Step = { when?: () => boolean; show: () => Ask };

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
export function begin(...steps: Step[]) {
  flow = { steps, at: 0 };
  if (steps[0]?.when?.() === false) next();
  else show();
}
export const keepTyped = () => view?.keep?.();
function leave() {
  keepTyped();
  byId('toast').hidePopover();
  flow = view = null;
  render();
  window.scrollTo(0, 0);
  document.querySelector<HTMLElement>('.end')?.focus({ preventScroll: true });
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
const next = () => step(1);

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
const main = (label: string, onclick: () => void) => h('button', { type: 'button', class: 'pill strong', onclick }, label);
const other = (label: string, onclick: () => void) => h('button', { type: 'button', class: 'pill', onclick }, label);
const quiet = (label: string, onclick: () => void) => h('button', { type: 'button', class: 'quiet', onclick }, label);
export const open = (n: Note) => void openNote(n).catch((error) => toast(message(error)));
const hint = (text: string) => h('p', { class: 'soft' }, text);
const box = (label: string, value: string, attributes = {}) => {
  const el = h('textarea', { class: 'answer', rows: 2, maxlength: 1500, 'aria-label': label, ...attributes });
  el.value = value;
  return el;
};
const end = (heading: () => string, ...body: (() => Kid)[]): Step => ({ show: () => ({ heading: heading(), body: body.map((part) => part()), buttons: [main('Done', leave)] }) });
export const from = (n: Note) => [courses().find((c) => n.courses.includes(c.id))?.name ?? n.source, nice(madeOn(n), { month: 'short', day: 'numeric' })].filter(Boolean).join(', ');
export const many = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;
/** "3 notes, 1 idea". An idea isn't counted as a note too. */
export function counted(all: Note[]) {
  const ideas = all.filter((n) => n.type === CONCEPT).length;
  return [all.length > ideas && many(all.length - ideas, 'note'), ideas && many(ideas, 'idea')].filter(Boolean).join(', ');
}
/** What was being written, in case Notion closes the app to show a note. Some phones don't allow this, and that's fine. */
const drafts = {
  get(id = ''): { question: string; words: string } {
    try {
      return { question: '', words: '', ...JSON.parse(localStorage.getItem(`brain:${id}`) ?? '{}') };
    } catch {
      return { question: '', words: '' };
    }
  },
  set(id: string, value: { question: string; words: string } | null) {
    try {
      if (value) localStorage.setItem(`brain:${id}`, JSON.stringify(value));
      else localStorage.removeItem(`brain:${id}`);
    } catch {}
  },
};

/* ---------- Sort ---------- */
const MEANS: Record<string, string> = {
  Concept: 'One idea worth remembering. It comes back as a card.',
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
/** A question and its answer. Notes sorted as a concept get one, and Find can change them. */
function cardStep(id: string, changing = false): Step {
  return {
    when: () => changing || (findNote(id)?.type === CONCEPT && findNote(id)?.status !== GONE && !findNote(id)!.words && !!findNote(id)!.name),
    show() {
      const n = findNote(id)!;
      // A title that asks something is the question already.
      const asks = !!n.words || n.name.endsWith('?');
      const question = box('Question', asks ? n.name : '', { placeholder: 'What, why or how…' });
      const words = box('Your answer', asks ? n.words : n.name);
      const go = main('', () => {
        const [q, a] = [question.value.trim(), words.value.trim()];
        if (q && a) quietly(makeCard(n, q, a));
        next();
      });
      const label = () => (go.textContent = question.value.trim() && words.value.trim() ? 'Save' : 'Skip');
      for (const el of [question, words]) el.addEventListener('input', label);
      label();
      return {
        heading: changing ? 'Change this card' : asks ? 'What’s the answer?' : 'What question does this answer?',
        body: [hint('You’ll see the question first, and the answer after.'), h('label', null, 'Question', question), h('label', null, 'Your answer', words)],
        buttons: [go],
      };
    },
  };
}
const sortSteps = (ids: string[]) => ids.slice(0, MOST).flatMap((id) => [sortStep(id), cardStep(id)]);
export const startSort = (ids = unsorted(notes()).map((n) => n.id)) =>
  begin(
    ...sortSteps(ids),
    end(
      () => (unsorted(notes()).length ? 'That’s enough for now.' : 'All sorted.'),
      () => hint(unsorted(notes()).length ? `${many(unsorted(notes()).length, 'note')} left for another time.` : 'Everything you wrote has a place.'),
    ),
  );
export const changeSort = (n: Note) => begin(sortStep(n.id), cardStep(n.id));
export const changeCard = (n: Note) => begin(cardStep(n.id, true));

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
      const part = h('div', { class: 'stack' });
      const reveal = h('button', { type: 'button', class: 'pill strong' }, 'Show answer');
      const yes = main('Got it', () => reply(true));
      const no = other('Not yet', () => reply(false));
      yes.hidden = no.hidden = true;
      reveal.addEventListener('click', () => {
        part.append(card.words ? h('p', { class: 'answer shown' }, card.words) : h('p', { class: 'soft shown' }, 'The answer is inside the note.'), h('div', null, quiet('Open note', () => open(card))));
        reveal.hidden = true;
        yes.hidden = no.hidden = false;
        yes.focus({ preventScroll: true });
      });
      return { above: 'Say it in your head first', heading: card.name, body: [part], buttons: [reveal, yes, no] };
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

/* ---------- Explain ---------- */
function explainSteps(given?: Note, optional = false): Step[] {
  let source = given ?? null;
  let typed = drafts.get(given?.id);
  /** The question it was saved with. Coming back to change it changes the same card. */
  let made = '';
  const keep = (values: Partial<typeof typed>) => {
    typed = { ...typed, ...values };
    if (!made) drafts.set(source!.id, typed);
  };
  const pick: Step = {
    show() {
      const all = toExplain(notes());
      const list = h('ul', null);
      const fill = (most: number) =>
        list.replaceChildren(
          ...all.slice(0, most).map((n) =>
            h('li', null, h('button', { type: 'button', class: 'name', onclick: () => ((source = n), (typed = drafts.get(n.id)), (made = ''), next()) }, n.name, h('small', { class: 'soft' }, from(n)))),
          ),
          ...(all.length > most ? [h('li', null, h('button', { type: 'button', class: 'name soft', onclick: () => fill(all.length) }, `Show all ${all.length}`))] : []),
        );
      fill(5);
      return { heading: 'Pick something to explain.', body: [hint('One idea from it is enough.'), list], buttons: optional ? [quiet('Skip this week', () => ((source = null), next()))] : [] };
    },
  };
  const question: Step = {
    when: () => !!source,
    show() {
      const el = box('Question', typed.question, { placeholder: 'What, why or how…' });
      const go = main('Next', next) as HTMLButtonElement;
      const follow = () => (go.disabled = !el.value.trim());
      el.addEventListener('input', follow);
      follow();
      return {
        above: source!.name,
        heading: 'What’s one question you can now answer?',
        body: [el],
        buttons: [go, other('Open note', () => open(source!))],
        keep: () => keep({ question: el.value.trim() }),
      };
    },
  };
  const words: Step = {
    when: () => !!source,
    show() {
      const n = source!;
      const el = box('Your answer', typed.words, { rows: 4 });
      const go = main('Save', () => {
        typed = { ...typed, words: el.value.trim() };
        const { question: q, words: a } = typed;
        const card = made ? notes().find((c) => c.type === CONCEPT && c.source === n.name && c.name === made) : undefined;
        made = q;
        drafts.set(n.id, null);
        quietly(
          (card ? makeCard(card, q, a) : explainNote(n, q, a)).catch((error) => {
            // The words stay on this phone for the next try.
            drafts.set(n.id, { question: q, words: a });
            throw error;
          }),
        );
        next();
      }) as HTMLButtonElement;
      const follow = () => (go.disabled = !el.value.trim());
      el.addEventListener('input', follow);
      follow();
      return {
        above: 'In your own words, without looking',
        heading: typed.question,
        body: [el],
        buttons: [go, other('Open note', () => open(n))],
        keep: () => keep({ words: el.value.trim() }),
      };
    },
  };
  return [...(given ? [] : [pick]), question, words];
}
export const startExplain = (n?: Note) =>
  begin(
    ...explainSteps(n),
    end(
      () => 'That one is yours now.',
      () => hint(`It comes back in ${WAITS[0]} days, then after a month, then after three.`),
    ),
  );

/* ---------- Sunday ---------- */
export function startSunday() {
  const today = lateDay();
  const log: Log = readLog(logOf(notes(), today)?.words ?? '');
  const cards = dueNow();
  known.clear();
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
          quietly(saveLog(log));
        },
      };
    },
  });
  begin(
    ...sortSteps(unsorted(notes()).map((n) => n.id)),
    ...cards.map(rememberStep),
    ...(week().some(explained) || !toExplain(notes()).length ? [] : explainSteps(undefined, true)),
    {
      show() {
        const all = week();
        return {
          heading: all.length ? `You wrote down ${many(all.length, 'thing')} this week.` : 'A quiet week.',
          body: [all.length ? h('ul', { class: 'wrote' }, all.slice(0, 20).map((n) => h('li', null, n.name))) : hint('That happens. One goal is enough to start again.')],
          buttons: [main('Next', next)],
        };
      },
    },
    question('stuck', 'What got you stuck?', 'It also joins the questions to bring in your hub.'),
    question('mistake', 'What mistake taught you something?', 'Write the rule you take from it.'),
    question('goal', 'What’s your one goal for next week?', 'You’ll see it here every day.'),
    end(
      () => 'Your week is closed.',
      () => (later.add(logName(today)), log.goal ? h('section', null, h('h2', null, 'Next week'), h('p', { class: 'answer' }, log.goal)) : hint('See you next week.')),
    ),
  );
}

/** When a card comes back, in words. */
export function comesBack(n: Note) {
  const day = dueOn(n);
  if (!day) return 'You passed all three reviews';
  return day <= lateDay() ? 'Ready to review' : `Comes back ${when(day, lateDay())}`;
}
