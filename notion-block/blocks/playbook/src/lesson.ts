/** The things you do one screen at a time: a lesson, a review, a quiz, finishing a module, and the week's log. */
import { add, lateDay, nice } from '../../today/src/dates';
import { h } from '../../today/src/dom';
import { field } from '../../today/src/ui';
import { goTo, quietly } from './app';
import { book, fileOf, inside, isReading, nameOf, plain, stepsOf, upper, type Chapter, type Module, type Placed, type Question, type Text } from './book';
import { all, finish, learned, miss, reviewed, saveLog, tick } from './data';
import { again, begin, leave, main, next, other, quiet, type Ask, type Screen } from './flow';
import { code, draw, follow, inline } from './rich';
import { AFTER, cases, dueOn, finished, has, interviews, left, missed, progress, quizable, readLog, reviewSteps, rowOf, sitting, weekOf, writeLog, type At, type Due, type Log } from './rules';

export const many = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;
export const bar = (done: number, of: number) => h('span', { class: 'line', 'aria-hidden': 'true' }, h('b', { style: `width:${of ? (done / of) * 100 : 0}%` }));
export const hint = (text: string) => h('p', { class: 'soft' }, text);
export const lead = (text: Text) => h('p', { class: 'lead' }, ...inline(text));
const LONG = 44;
const on = (day: string) => nice(day, { month: 'long', day: 'numeric' });

/** With time to open "Show me" and look at the example. */
export const minutes = (steps: Placed[]) => `about ${many(Math.max(1, Math.round(steps.map((s) => `${plain(nameOf(s))} ${inside(s)}`).join(' ').split(/\s+/).length / 120)), 'minute')}`;

/* ---------- One step ---------- */
export type Done = (knew: boolean) => void;
/** Something to open, closed at first. */
const fold = (label: string, kind: string, ...kids: (HTMLElement | false | '' | undefined)[]) => h('details', { class: kind }, h('summary', null, label), h('div', { class: 'text' }, ...kids));
const callout = (name: string, text: Text) => h('div', { class: 'callout' }, h('div', null, h('p', { class: 'small' }, name), h('p', null, ...inline(text))));
/** What a strong answer has in it, and then one that does. */
const strong = (points: Text[], example?: Text) => [h('div', { class: 'text' }, h('h2', null, 'A strong answer'), ...draw([['ul', points]])), example !== undefined && h('div', { class: 'text' }, h('h2', null, 'For example'), lead(example))];

type Idea = Extract<Placed, { kind: 'idea' }>;
/** Short at first. The example, the mistake people make and where it comes from are behind one tap. */
const showMe = (s: Idea) =>
  (s.more || s.trap || s.source) &&
  fold(s.more ? 'Show me' : 'More', 'showme', ...draw(s.more ?? []), s.trap && callout('Watch out', s.trap), s.source && h('p', { class: 'small soft' }, 'Read more: ', h('button', { type: 'button', class: 'link', onclick: () => follow(s.source!.url) }, s.source.name)));
const ideaScreen = (above: string, s: Idea, done: Done): Screen => () => {
  const more = showMe(s);
  return { above, heading: [s.name], long: s.name.length > LONG, body: [lead(s.text), ...(more ? [more] : [])], buttons: [main('Got it', () => done(true)), quiet('Not clear yet', () => done(false))] };
};

/** Shows the answer only once you have tried. `show` stands under the question. */
function askScreen(above: string, q: Question, done: Done, hintText = q.show ? 'Say what you expect first, then check.' : 'Answer out loud first, then check.'): Screen {
  if (q.choices) return choiceScreen(above, q, done);
  return () => {
    const shown = h('div', { class: 'answer-of', tabindex: '-1', hidden: true }, ...(q.points ? strong(q.points, q.answer) : [q.answer !== undefined && lead(q.answer)]));
    const tip = hint(hintText);
    const knew = main('Got it', () => done(true));
    const not = other('Not yet', () => done(false));
    const show = main('Show answer', () => {
      shown.hidden = knew.hidden = not.hidden = false;
      show.hidden = tip.hidden = true;
      shown.focus({ preventScroll: true });
    });
    knew.hidden = not.hidden = true;
    return { above, ...asked(q), body: [...draw(q.show ?? []), tip, shown], buttons: [show, knew, not] };
  };
}
export const asked = (q: Question): Pick<Ask, 'heading' | 'long'> => ({ heading: inline(q.ask), long: plain(q.ask).length > LONG });
/** Pick one, and then every choice says why. They stand in another order each time. */
export function choiceScreen(above: string, q: Question, done: Done): Screen {
  return () => {
    const choices = q.choices!.map((c) => ({ c, by: Math.random() })).sort((a, b) => a.by - b.by).map((x) => x.c);
    let right = false;
    const says = h('p', { class: 'said', role: 'status' });
    const go = main('Next', () => done(right));
    const list = h('div', { class: 'options' });
    const answer = (picked?: (typeof choices)[0]) => {
      right = !!picked?.right;
      says.textContent = right ? 'Right.' : picked ? 'Not quite.' : 'Here’s why.';
      list.replaceChildren(
        ...choices.map((c) =>
          h('div', { class: `option ${c.right ? 'right' : ''} ${c === picked ? 'picked' : ''}` }, h('p', null, h('b', null, c.right ? 'Right answer' : c === picked ? 'Your pick' : 'Not this one'), ...inline(c.text)), h('p', { class: 'soft' }, ...inline(c.why))),
        ),
      );
      skip.hidden = true;
      go.hidden = false;
      go.focus({ preventScroll: true });
    };
    const skip = quiet('I don’t know', () => answer());
    go.hidden = true;
    list.append(...choices.map((c, i) => h('button', { type: 'button', class: 'option', 'data-key': String(i + 1), onclick: () => answer(c) }, h('span', { 'aria-hidden': 'true' }, String(i + 1)), h('span', null, ...inline(c.text)))));
    return { above, ...asked(q), body: [...draw(q.show ?? []), list, says], buttons: [go, skip] };
  };
}
/** What you see, a few questions about it, and then what it was. */
function caseScreens(above: string, s: Extract<Placed, { kind: 'case' }>, done: Done): Screen[] {
  let all = true;
  return [
    () => ((all = true), { above, heading: [s.name], long: s.name.length > LONG, body: [lead(s.text), ...draw(s.show ?? [])], buttons: [main('Look into it', next), quiet('Later', leave)] }),
    ...s.stages.map((q, i) => askScreen(`${s.name}, ${i + 1} of ${s.stages.length}`, q, (knew) => ((all &&= knew), next()))),
    () => ({ above: s.name, heading: ['What it was'], body: [lead(s.cause), callout('So it doesn’t come back', s.prevent)], buttons: [main('Done', () => done(all))] }),
  ];
}
function codeScreen(above: string, s: Extract<Placed, { kind: 'code' }>, done: Done): Screen {
  return () => ({
    above,
    heading: ['Type this yourself'],
    wide: true,
    body: [hint('In your editor, without pasting. Guess what it does before you run it.'), code(s.sample)],
    buttons: [main('I typed it', () => done(true)), quiet('Later', () => done(false))],
  });
}
/** The answer waits until you ask for it. */
function exerciseScreen(above: string, s: Extract<Placed, { kind: 'exercise' }>, done: Done): Screen {
  return () => ({
    above,
    heading: ['Exercise'],
    body: [
      lead(s.text),
      ...(s.check ? [callout('It’s right when', upper(s.check))] : []),
      ...(s.hint || s.answer ? [h('div', { class: 'folds' }, s.hint && fold('Give me a hint', 'group', ...draw([['p', s.hint]])), s.answer && fold('Show a worked answer', 'group', ...draw(s.answer)))] : []),
    ],
    buttons: [main('Done', () => done(true)), quiet('Later', () => done(false))],
  });
}
function screensOf(s: Placed, done: Done): Screen[] {
  const inChapter = s.chapter.steps.filter((x) => isReading(x) === isReading(s));
  const above = `${s.chapter.name}${s.chapter.name.endsWith('?') ? '' : ','} ${inChapter.findIndex((x) => x.id === s.id) + 1} of ${inChapter.length}`;
  if (s.kind === 'idea') return [ideaScreen(above, s, done)];
  if (s.kind === 'code') return [codeScreen(above, s, done)];
  if (s.kind === 'case') return caseScreens(above, s, done);
  return [s.kind === 'question' ? askScreen(above, s, done) : exerciseScreen(above, s, done)];
}
/** What a tick counts for in the week. */
export const partOf = (s: Placed) => (isReading(s) ? 'learn' : s.kind === 'exercise' && s.version ? 'build' : 'practice');
/** Remembers a step you got, and moves on. One you didn't get stays as it was, and comes back. */
const keep = (m: Module, s: Placed, got?: () => void) => (knew: boolean) => {
  if (knew) {
    got?.();
    quietly(has(all(), m.id, s.id) ? learned(m, s.id) : tick(m, [s.id], true, partOf(s)));
  } else if (isReading(s)) quietly(miss(m, s.id));
  next();
};
/** Opens one thing out of a list, with its neighbours before and after it. */
export function open(m: Module, id: string, among = stepsOf(m).find((x) => x.id === id)!.chapter.steps.map((x) => x.id)) {
  const screens = stepsOf(m).filter((s) => among.includes(s.id)).map((s) => ({ id: s.id, screens: screensOf(s, keep(m, s)) }));
  const at = screens.findIndex((x) => x.id === id);
  begin(screens.flatMap((x) => x.screens), screens.slice(0, at).flatMap((x) => x.screens).length);
}

/* ---------- A lesson ---------- */
const chapterOf = (m: Module, chapter: Chapter) => `${m.name}, chapter ${m.chapters.indexOf(chapter) + 1} of ${m.chapters.length}`;
export function learn(m: Module, deep = false, more = false) {
  const steps = sitting(all(), m, deep);
  const { chapter } = steps[0]!;
  const ticked = (s: Placed) => has(all(), m.id, s.id);
  const before = stepsOf(m);
  const last = before.slice(0, before.indexOf(steps[0]!)).filter((s) => s.kind === 'idea' && ticked(s)).at(-1);
  let got = 0;
  const screens: Screen[] = [];
  if (!before.some(ticked)) screens.push(() => ({ above: `${m.label}, ${many(m.chapters.length, 'chapter')}`, heading: [m.name], body: [lead(m.why)], buttons: [main('Start', next)] }));
  // What you recall before you go on stays longer than what you read twice.
  if (!more && last?.kind === 'idea') screens.push(askScreen('Warm up', { ask: `What do you remember about “${last.name}”?`, answer: last.text }, () => next(), 'Say it in your own words first.'));
  if (chapter.intro && !before.some((s) => s.chapter === chapter && ticked(s))) screens.push(() => ({ above: chapterOf(m, chapter), heading: [chapter.name], body: [lead(chapter.intro!)], buttons: [main('Start', next)] }));
  screens.push(...steps.flatMap((s) => screensOf(s, keep(m, s, () => got++))));
  screens.push(() => {
    const reading = before.filter((s) => s.chapter === chapter && isReading(s));
    const rest = reading.filter((s) => !ticked(s)).length;
    const unread = left(all(), m, (s) => s.deep === deep && isReading(s)).length;
    const work = before.filter((s) => s.chapter === chapter && !isReading(s) && !ticked(s));
    const doIt = () => (leave(), goTo({ show: 'practice' }));
    const on = () => learn(m, deep, true);
    const buttons = rest ? [main('Keep going', on)] : work.length ? [main('See the practice', doIt), ...(unread ? [quiet('Next chapter', on)] : [])] : unread ? [main('Next chapter', on)] : [];
    return {
      above: m.name,
      heading: [rest ? (got ? `${many(got, 'step')} done.` : 'Enough for now.') : unread ? 'You’ve read this chapter.' : 'You’ve read all of it.'],
      body: [
        h('div', { class: 'bared' }, h('p', null, `${reading.length - rest} of ${reading.length} in “${chapter.name}”`), bar(reading.length - rest, reading.length)),
        ...(got < steps.length ? [hint('What wasn’t clear comes back next time.')] : []),
        ...(rest || !work.length ? [] : [hint(`Now do it yourself: ${many(work.length, 'thing')} to practice.`)]),
      ],
      buttons: buttons.length ? [buttons[0]!, other('Done', leave), ...buttons.slice(1)] : [main('Done', leave)],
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
          ...(m.chapters.some((c) => c.deep) ? [hint('There’s also a part that goes deeper, whenever it suits you.')] : []),
          ...(after ? [hint(`Next module: ${after.name}.`)] : []),
        ],
        buttons: [main('Done', leave)],
      };
    },
  ]);
}

/* ---------- Reviews, quizzes and other practice ---------- */
/** An idea has to be explained. A question is a question. */
const recall = (above: string, s: Placed, done: Done) => askScreen(above, s.kind === 'question' ? s : { ask: `Explain “${plain(nameOf(s))}” in your own words.`, answer: s.kind === 'idea' ? s.text : '' }, done);
/** What you missed comes back in the app, and what you know no longer does. */
const note = ({ module, step }: At, knew: boolean) => quietly(knew ? learned(module, step.id) : miss(module, step.id));
export function review(due: Due) {
  const m = due.module;
  let saved = false;
  const ask = (s: Placed): Screen => {
    let first = true;
    const screen: Screen = recall(`${m.name}, review ${due.nth} of ${AFTER.length}`, s, (knew) => {
      if (first) note({ module: m, step: s }, knew);
      first = false;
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
      const sample = stepsOf(m).find((s) => s.kind === 'code');
      return {
        above: m.name,
        heading: [due.nth < AFTER.length ? 'You still know it.' : 'This one is yours now.'],
        body: [
          lead(back ? `It comes back on ${on(back)}.` : 'That was the third and last review.'),
          ...(due.nth === 1 && sample ? [hint(`This week, write ${fileOf(sample.sample)} again in an empty file, without looking.`)] : []),
        ],
        buttons: [main('Done', leave)],
      };
    },
  ]);
}
/** Asks a few things from anywhere, and says at the end what to look at again. */
function run(picked: At[], screen: (x: At, done: Done) => Screen[]) {
  const knew = new Map<At, boolean>();
  begin([
    ...picked.flatMap((x) => screen(x, (yes) => (knew.set(x, yes), note(x, yes), next()))),
    () => {
      const right = [...knew.values()].filter(Boolean).length;
      const wrong = picked.filter((x) => knew.get(x) === false);
      return {
        heading: [`You knew ${right} of ${picked.length}.`],
        body: wrong.length ? [hint('Worth another look:'), h('ul', null, wrong.map(({ module, step }) => h('li', null, h('button', { type: 'button', class: 'name', onclick: () => open(module, step.id) }, h('span', null, ...inline(nameOf(step))), h('small', { class: 'soft' }, module.name)))))] : [hint(picked.length > 1 ? 'All of them, without looking.' : 'Without looking.')],
        buttons: [main('Done', leave)],
      };
    },
  ]);
}
const from = ({ module }: At) => module.name;
const pick = (all: At[], size: number) => {
  const rest = [...all];
  return Array.from({ length: Math.min(size, rest.length) }, () => rest.splice(Math.floor(Math.random() * rest.length), 1)[0]!);
};
export const quiz = () => run(pick(quizable(all()), 5), (x, done) => [recall(from(x), x.step, done)]);
/** What you didn't know before, the oldest first. */
export const goOver = () => run(missed(all()).slice(0, 8), (x, done) => (x.step.kind === 'case' ? caseScreens(from(x), x.step, done) : [recall(from(x), x.step, done)]));
/** Ticks it too, because you've done it. */
const counts = (x: At, done: Done): Done => (knew) => {
  if (knew && !has(all(), x.module.id, x.step.id)) quietly(tick(x.module, [x.step.id], true, 'learn'));
  done(knew);
};
/** The next case you haven't solved, or any one of them. */
export function solve() {
  const open = cases(all());
  const fresh = open.filter(({ module, step }) => !has(all(), module.id, step.id));
  run(fresh.length ? fresh.slice(0, 1) : pick(open, 1), (x, done) => (x.step.kind === 'case' ? caseScreens(from(x), x.step, counts(x, done)) : []));
}
export function interview() {
  const open = interviews(all());
  const fresh = open.filter(({ module, step }) => !has(all(), module.id, step.id));
  const picked = [...fresh.slice(0, 3), ...pick(open.filter((x) => !fresh.includes(x)), 3 - Math.min(3, fresh.length))];
  run(picked, (x, done) => (x.step.kind === 'question' ? [askScreen(`Interview, ${from(x)}`, x.step, counts(x, done), 'Stand up and answer for a minute or two, as if someone asked.')] : []));
}

/* ---------- The week's log ---------- */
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
