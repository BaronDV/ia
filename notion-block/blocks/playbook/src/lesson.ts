/** The things you do one screen at a time: a lesson, a review, a quiz, finishing a module, and the Sunday log. */
import { add, lateDay, nice } from '../../today/src/dates';
import { h } from '../../today/src/dom';
import { field } from '../../today/src/ui';
import { goTo, quietly } from './app';
import { book, fileOf, isReading, plain, stepsOf, upper, type Module, type Step, type Text } from './book';
import { all, finish, reviewed, saveLog, tick } from './data';
import { again, begin, leave, main, next, other, quiet, type Screen } from './flow';
import { code, inline } from './rich';
import { AFTER, dueOn, finished, has, left, progress, quizable, readLog, reviewSteps, rowOf, weekOf, writeLog, type Due, type Log } from './rules';

export const many = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;
export const bar = (done: number, of: number) => h('span', { class: 'line', 'aria-hidden': 'true' }, h('b', { style: `width:${of ? (done / of) * 100 : 0}%` }));
const hint = (text: string) => h('p', { class: 'soft' }, text);
const lead = (text: Text) => h('p', { class: 'lead' }, ...inline(text));
const LONG = 44;
const on = (day: string) => nice(day, { month: 'long', day: 'numeric' });

/** How many short steps one sitting has. */
export const SITTING = 4;
export const sitting = (m: Module, deep = false) => left(all(), m, (s) => s.deep === deep && isReading(s)).slice(0, SITTING);
export const minutes = (steps: Step[]) => {
  const words = steps.map((s) => (s.kind === 'idea' ? plain(s.text) : s.kind === 'question' ? plain(s.ask) + plain(s.answer) : '')).join(' ').split(/\s+/).length;
  return `about ${many(Math.max(1, Math.round(words / 100)), 'minute')}`;
};

/* ---------- One step ---------- */
type Done = (knew: boolean) => void;
function ideaScreen(m: Module, s: Extract<Step, { kind: 'idea' }>, done: Done): Screen {
  return () => {
    const ideas = stepsOf(m).filter((x) => x.kind === 'idea' && x.deep === s.deep);
    return {
      above: `${m.name}, ${s.deep ? 'deeper ' : ''}idea ${ideas.indexOf(s) + 1} of ${ideas.length}`,
      heading: [s.name],
      long: s.name.length > LONG,
      body: [lead(s.text)],
      buttons: [main('Got it', () => done(true)), quiet('Not clear yet', () => done(false))],
    };
  };
}
/** Asks first. The answer shows only once you have tried. */
function askScreen(above: string, heading: Text, answer: Text, done: Done, hintText = 'Answer out loud first, then check.'): Screen {
  return () => {
    const shown = h('div', { class: 'answer-of', tabindex: '-1', hidden: true }, lead(answer));
    const tip = hint(hintText);
    const knew = main('Got it', () => done(true));
    const not = other('Not yet', () => done(false));
    const show = main('Show answer', () => {
      shown.hidden = knew.hidden = not.hidden = false;
      show.hidden = tip.hidden = true;
      shown.focus({ preventScroll: true });
    });
    knew.hidden = not.hidden = true;
    return { above, heading: inline(heading), long: plain(heading).length > LONG, body: [tip, shown], buttons: [show, knew, not] };
  };
}
function codeScreen(m: Module, s: Extract<Step, { kind: 'code' }>, done: Done): Screen {
  return () => ({
    above: m.name,
    heading: ['Type this yourself'],
    wide: true,
    body: [hint('In your editor, without pasting. Guess what it does before you run it.'), code(s.sample)],
    buttons: [main('I typed it', () => done(true)), quiet('Later', () => done(false))],
  });
}
function screenOf(m: Module, s: Step, done: Done): Screen {
  if (s.kind === 'idea') return ideaScreen(m, s, done);
  if (s.kind === 'code') return codeScreen(m, s, done);
  if (s.kind === 'question') return askScreen(`${m.name}, check yourself`, s.ask, s.answer, done);
  return () => ({ above: m.name, heading: ['Exercise'], body: [lead(s.text)], buttons: [main('Done', () => done(true)), quiet('Later', () => done(false))] });
}
/** Remembers a step you got, and moves on. One you didn't get stays as it was. */
const keep = (m: Module, s: Step, got?: () => void) => (knew: boolean) => {
  if (knew) {
    got?.();
    if (!has(all(), m.id, s.key)) quietly(tick(m, [s.key], true, isReading(s) ? 'learn' : s.kind === 'exercise' && s.version ? 'build' : 'practice'));
  }
  next();
};
/** Opens one thing out of a list, with its neighbours before and after it. */
export function open(m: Module, key: string) {
  const s = stepsOf(m).find((x) => x.key === key)!;
  const group = stepsOf(m).filter((x) => x.kind === s.kind && x.deep === s.deep);
  begin(group.map((x) => screenOf(m, x, keep(m, x))), group.indexOf(s));
}

/* ---------- A lesson ---------- */
export function learn(m: Module, deep = false, more = false) {
  const steps = sitting(m, deep);
  const known = stepsOf(m).filter((s) => has(all(), m.id, s.key));
  const last = known.filter((s) => s.kind === 'idea' && s.deep === deep).at(-1);
  let got = 0;
  const screens: Screen[] = [];
  if (!known.length) screens.push(() => ({ above: `${m.label}, ${many(m.hours, 'hour')}`, heading: [m.name], body: [lead(m.why)], buttons: [main('Start', next)] }));
  if (deep && !known.some((s) => s.deep)) screens.push(() => ({ above: `${m.name}, ${many(m.deeper!.hours, 'hour')} more`, heading: ['Going deeper'], body: [lead(m.deeper!.intro)], buttons: [main('Start', next)] }));
  // What you recall before you go on stays longer than what you read twice.
  if (!more && last?.kind === 'idea') {
    screens.push(askScreen('Warm up', `What do you remember about “${last.name}”?`, last.text, () => next(), 'Say it in your own words first.'));
  }
  screens.push(...steps.map((s) => screenOf(m, s, keep(m, s, () => got++))));
  screens.push(() => {
    const rest = left(all(), m, (s) => s.deep === deep && isReading(s)).length;
    const of = stepsOf(m).filter((s) => s.deep === deep && isReading(s)).length;
    const work = left(all(), m, (s) => s.deep === deep && !isReading(s)).length;
    return {
      above: m.name,
      heading: [rest ? (got ? `${many(got, 'step')} done.` : 'Enough for now.') : 'You’ve read all of it.'],
      body: [
        h('div', { class: 'bared' }, h('p', null, `${of - rest} of ${of} read`), bar(of - rest, of)),
        ...(got < steps.length ? [hint('What wasn’t clear comes back next time.')] : []),
        ...(rest || !work ? [] : [hint(`Next comes practice: ${many(work, 'thing')} to do.`)]),
      ],
      buttons: [
        ...(rest ? [main('Keep going', () => learn(m, deep, true))] : work ? [main('See the practice', () => (leave(), goTo({ show: 'practice' })))] : []),
        ...(rest || work ? [other('Done', leave)] : [main('Done', leave)]),
      ],
    };
  });
  begin(screens);
}

/* ---------- Finishing a module ---------- */
export function finishing(m: Module) {
  const rest = left(all(), m, (s) => !s.deep).length;
  begin([
    () => ({
      above: m.name,
      heading: ['Can you do this?'],
      body: [
        lead(upper(m.done)),
        ...(m.gate ? [h('div', { class: 'callout' }, h('p', null, 'The next modules build on this one. Stay here until it’s true.'))] : []),
        ...(rest ? [hint(`${many(rest, 'step')} in this module ${rest === 1 ? 'isn’t' : 'aren’t'} ticked yet.`)] : []),
      ],
      buttons: [main('Yes, I can', () => (quietly(finish(m)), next())), other('Not yet', leave)],
    }),
    () => {
      const days = AFTER.map((after) => on(add(lateDay(), after)));
      const after = book.modules.find((x) => !finished(all(), x));
      return {
        above: m.name,
        heading: ['First pass finished.'],
        body: [
          lead(`It comes back on ${days[0]}, ${days[1]} and ${days[2]}, so it stays with you.`),
          ...(m.deeper ? [hint(`There’s also a deeper part, ${many(m.deeper.hours, 'hour')}, whenever it suits you.`)] : []),
          ...(after ? [hint(`Next module: ${after.name}.`)] : []),
        ],
        buttons: [main('Done', leave)],
      };
    },
  ]);
}

/* ---------- Reviews and quizzes ---------- */
const recall = (above: string, s: Step, done: Done) =>
  s.kind === 'idea' ? askScreen(above, `Explain “${s.name}” in your own words.`, s.text, done) : askScreen(above, s.kind === 'question' ? s.ask : '', s.kind === 'question' ? s.answer : '', done);
export function review(due: Due) {
  const m = due.module;
  let saved = false;
  const ask = (s: Step): Screen => {
    const screen: Screen = recall(`${m.name}, review ${due.nth} of ${AFTER.length}`, s, (knew) => {
      if (!knew) again(screen);
      next();
    });
    return screen;
  };
  begin([
    ...reviewSteps(all(), due).map(ask),
    () => {
      // After this screen is built, because saving draws the page again.
      if (!saved) queueMicrotask(() => quietly(reviewed(m, due.nth)));
      saved = true;
      const row = rowOf(all(), m.id);
      const reviews = [...(row?.reviews ?? ['', '', ''])] as [string, string, string];
      reviews[due.nth - 1] = lateDay();
      const back = row && dueOn({ ...row, reviews });
      return {
        above: m.name,
        heading: [due.nth < AFTER.length ? 'You still know it.' : 'This one is yours now.'],
        body: [
          lead(back ? `It comes back on ${on(back)}.` : 'That was the third and last review.'),
          ...(due.nth === 1 && m.code ? [hint(`This week, write ${fileOf(m.code[0]!)} again in an empty file, without looking.`)] : []),
        ],
        buttons: [main('Done', leave)],
      };
    },
  ]);
}
export function quiz(size = 5) {
  const from = quizable(all());
  const picked = Array.from({ length: Math.min(size, from.length) }, () => from.splice(Math.floor(Math.random() * from.length), 1)[0]!);
  const knew = new Map<number, boolean>();
  begin([
    ...picked.map(({ module, step }, i) => recall(module.name, step, (yes) => (knew.set(i, yes), next()))),
    () => {
      const right = [...knew.values()].filter(Boolean).length;
      const missed = picked.filter((_, i) => knew.get(i) === false);
      return {
        heading: [`You knew ${right} of ${picked.length}.`],
        body: missed.length ? [hint('Worth another look:'), h('ul', null, missed.map(({ module, step }) => h('li', null, h('button', { type: 'button', class: 'name', onclick: () => open(module, step.key) }, ...inline(step.kind === 'idea' ? step.name : step.kind === 'question' ? step.ask : ''), h('small', { class: 'soft' }, module.name)))))] : [hint('All of them, without looking.')],
        buttons: [main('Done', leave)],
      };
    },
  ]);
}

/* ---------- The Sunday log ---------- */
export function writeWeek() {
  const before = weekOf(all(), lateDay());
  const log = readLog(before?.words);
  let hours = before?.hours ?? null;
  const box = (key: keyof Log, label: string, placeholder = '') => {
    const el = h('textarea', { class: 'answer', rows: 2, maxlength: 1500, placeholder });
    el.value = log[key];
    el.addEventListener('input', () => (log[key] = el.value));
    return field(label, el);
  };
  const save = () => {
    const row = weekOf(all(), lateDay());
    if (writeLog(log) !== (row?.words ?? '') || hours !== (row?.hours ?? null)) quietly(saveLog(writeLog(log), hours));
  };
  const count = h('input', { type: 'number', inputmode: 'decimal', min: 0, max: 99, step: 'any' });
  count.value = hours === null ? '' : String(hours);
  count.addEventListener('input', () => (hours = count.value === '' || !count.validity.valid ? null : Number(count.value)));
  begin([
    () => ({ above: 'Your week', heading: ['What did you learn and build?'], body: [box('learned', 'Learned'), box('built', 'Built')], buttons: [main('Next', next)], keep: save }),
    () => ({
      above: 'Your week',
      heading: ['What tripped you up?'],
      body: [box('stuck', 'Stuck on'), box('mistake', 'A mistake, and the rule you take from it'), box('byHand', 'Written by hand, without AI')],
      buttons: [main('Next', next)],
      keep: save,
    }),
    () => ({ above: 'Your week', heading: ['And next week?'], body: [box('goal', 'One goal'), field('Hours you studied this week', count)], buttons: [main('Save', next)], keep: save }),
    () => {
      const p = book.modules.filter((m) => finished(all(), m)).length;
      return { above: 'Your week', heading: ['That’s your week.'], body: [...(log.goal.trim() ? [lead(log.goal.trim())] : []), hint(`${many(p, 'module')} finished so far.`)], buttons: [main('Done', leave)] };
    },
  ]);
}
export const part = (m: Module, deep = false) => progress(all(), m, deep);
