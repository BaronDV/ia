/** Exam practice: a few questions with the reasons right away, or a whole exam against the clock. */
import { lateDay, nice } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { quietly } from './app';
import { examOf, moduleOf, stepsOf, type Exam, type Topic } from './book';
import { all, saveMarks, tickWeek } from './data';
import { again, begin, leave, main, next, other, quiet, type Screen } from './flow';
import { asked, bar, choiceScreen, hint, lead, many, open } from './lesson';
import { AIM, bestOf, isRight, marked, marksOf, questionsIn, scores, some, weakest, whole, type Item, type Marks, type Score } from './marks';
import { draw, inline, links } from './rich';

const now = (exam: Exam) => marksOf(all(), exam);
const keep = (exam: Exam, marks: Marks) => quietly(saveMarks(exam, marks));

/* ---------- What to read after it ---------- */
/** The ideas behind what you got wrong, each one once. */
function readAgain(wrong: Item[]) {
  const ideas = wrong.flatMap(({ goal }) => {
    const m = moduleOf(goal.module);
    return m ? goal.ideas.flatMap((id) => stepsOf(m).filter((s) => s.id === id).map((s) => ({ m, s }))) : [];
  });
  const once = ideas.filter((x, i) => ideas.findIndex((y) => y.s === x.s && y.m === x.m) === i).slice(0, 8);
  return h(
    'section',
    { class: 'block' },
    h('h2', { class: 'small' }, 'Read this again'),
    h('ul', null, once.map(({ m, s }) => h('li', null, h('button', { type: 'button', class: 'name', onclick: () => open(m, s.id, [s.id]) }, h('span', null, s.kind === 'idea' && s.name), h('small', { class: 'soft' }, s.chapter.name), icon('next'))))),
  );
}

/* ---------- A few at a time ---------- */
/** One you get wrong comes again before the end, but the first answer is the one that counts. */
function practice(exam: Exam, picked: Item[]) {
  const wrong: Item[] = [];
  const seen = new Set<Item>();
  const ask = (x: Item, i: number): Screen => {
    const above = () => (seen.has(x) ? `Once more, ${x.topic.name}` : `${i + 1} of ${picked.length}, ${x.topic.name}`);
    const screen: Screen = () =>
      choiceScreen(above(), x.question, (knew) => {
        if (!seen.has(x)) {
          seen.add(x);
          keep(exam, marked(now(exam), x.id, knew));
          if (!knew) wrong.push(x);
        }
        if (!knew) again(screen);
        next();
      })();
    return screen;
  };
  begin([
    ...picked.map(ask),
    () => {
      if (seen.size) queueMicrotask(() => quietly(tickWeek('review')));
      const right = seen.size - wrong.length;
      return {
        above: exam.name,
        heading: [`${right} of ${picked.length} right.`],
        body: wrong.length ? [readAgain(wrong)] : [hint('All of them.')],
        buttons: [main('Ten more', () => practice(exam, some(exam, now(exam), TEN))), other('Done', leave)],
      };
    },
  ]);
}
const TEN = 10;

/* ---------- The whole thing ---------- */
/** How often an open exam is saved, in seconds. Every answer saves it too. */
const SAVE = 60;
function sit(exam: Exam, at?: number) {
  const marks = now(exam);
  const byId = new Map(questionsIn(exam).map((x) => [x.id, x]));
  // A question that's gone from the book is gone from the exam.
  const sheet = (marks.open?.asked ?? whole(exam, marks).map((x) => ({ id: x.id }) as { id: string; pick?: number })).filter((a) => byId.has(a.id)).map((a) => ({ ...a }));
  let used = marks.open?.used ?? 0;
  let handedIn = false;
  let tick = Date.now();
  let saved = used;
  // The clock ticks while a question is on screen. It stands still while the iPad sleeps, or after you close it.
  const pass = () => {
    const gone = (Date.now() - tick) / 1000;
    if (gone < 5) used += gone;
    tick = Date.now();
  };
  const left = () => exam.minutes * 60 - used;
  const save = () => {
    if (handedIn) return;
    saved = used;
    keep(exam, { ...now(exam), open: { used, asked: sheet } });
  };
  const orders = new Map<string, number[]>();
  const orderOf = (x: Item) => {
    if (!orders.has(x.id)) orders.set(x.id, x.question.choices.map((_, i) => ({ i, by: Math.random() })).sort((a, b) => a.by - b.by).map((o) => o.i));
    return orders.get(x.id)!;
  };
  const clock = () => {
    const el = h('span', { role: 'timer' });
    const tell = () => {
      const min = Math.ceil(left() / 60);
      el.textContent = min > 0 ? `${many(min, 'minute')} left` : 'Time’s up';
      if (left() <= 0 && el.isConnected) end();
    };
    tell();
    // It's drawn first, and then put on the page. Once it's off the page, it stops.
    const timer = setInterval(() => {
      if (!el.isConnected) return clearInterval(timer);
      if (document.hidden) return;
      pass();
      if (used - saved > SAVE) save();
      tell();
    }, 1000);
    return el;
  };
  const end = () => begin(screens, sheet.length);
  const question = (a: (typeof sheet)[0], i: number): Screen => () => {
    const x = byId.get(a.id)!;
    const list = h('div', { class: 'options', role: 'group', 'aria-labelledby': 'ask' });
    const fill = () =>
      list.replaceChildren(
        ...orderOf(x).map((c, n) => {
          const on = a.pick === c;
          const choose = () => {
            a.pick = c;
            save();
            fill();
            go.focus({ preventScroll: true });
          };
          return h('button', { type: 'button', class: `option ${on ? 'chosen' : ''}`, 'aria-pressed': String(on), 'data-key': String(n + 1), onclick: choose }, h('span', { 'aria-hidden': 'true' }, String(n + 1)), h('span', null, ...inline(x.question.choices[c]!.text)));
        }),
      );
    fill();
    const last = i + 1 === sheet.length;
    const go = main(last ? 'Finish' : 'Next', next);
    return { above: h('span', null, `${i + 1} of ${sheet.length}, `, clock()), ...asked(x.question), body: [...draw(x.question.show ?? []), list], buttons: [go, ...(last ? [] : [quiet('To the end', end)])], keep: save };
  };
  const handIn: Screen = () => {
    const empty = sheet.map((a, i) => ({ a, i })).filter(({ a }) => a.pick === undefined);
    const over = left() <= 0;
    return {
      above: exam.name,
      heading: [over ? 'Time’s up.' : empty.length ? `${many(empty.length, 'question')} still open.` : 'All answered.'],
      body: [
        hint(over ? 'In the real exam, it ends here too.' : empty.length ? 'A wrong answer costs nothing, so never leave one open.' : 'Go back if you’re not sure of one. Or see how you did.'),
        ...(empty.length && !over ? [h('div', { class: 'numbers' }, empty.map(({ i }) => h('button', { type: 'button', class: 'pill', 'aria-label': `Question ${i + 1}`, onclick: () => begin(screens, i) }, String(i + 1))))] : []),
      ],
      buttons: [main('See my result', () => result(exam, sheet, () => (handedIn = true)))],
      keep: save,
    };
  };
  const screens: Screen[] = [...sheet.map(question), handIn];
  if (!marks.open) save();
  const first = sheet.findIndex((a) => a.pick === undefined);
  begin(screens, at ?? (first < 0 ? sheet.length : first));
}
function result(exam: Exam, sheet: { id: string; pick?: number }[], done: () => void) {
  const byId = new Map(questionsIn(exam).map((x) => [x.id, x]));
  const items = sheet.map((a) => ({ x: byId.get(a.id)!, knew: isRight(byId.get(a.id)!, a.pick) }));
  const right = items.filter((i) => i.knew).length;
  const wrong = items.filter((i) => !i.knew).map((i) => i.x);
  done();
  const { open: _open, ...before } = now(exam);
  const marks = items.reduce((m, { x, knew }) => marked(m, x.id, knew), before as Marks);
  keep(exam, { ...marks, sat: [...marks.sat, { on: lateDay(), right, of: items.length }] });
  quietly(tickWeek('review'));
  const topics = exam.topics.map((topic): Score => {
    const mine = items.filter(({ x }) => x.topic === topic);
    return { topic, right: mine.filter((i) => i.knew).length, asked: mine.length, of: mine.length };
  });
  const share = right / items.length;
  begin([
    () => ({
      above: exam.name,
      heading: [`${right} of ${items.length} right.`],
      body: [
        lead(share >= AIM ? 'That’s where you want to be. Do it once more in a few days, and then book the real one.' : share >= 0.65 ? 'You’re close. The topics with the shortest bars bring you the most.' : 'Now you know where to look. Go over the mistakes first, and then do ten at a time.'),
        h('ul', { class: 'scores' }, topics.filter((s) => s.of).map((s) => h('li', null, h('div', { class: 'bared' }, h('p', null, s.topic.name, h('small', { class: 'soft' }, `${s.right} of ${s.of}`)), bar(s.right, s.of))))),
        h('p', { class: 'soft' }, ...inline(exam.pass)),
      ],
      buttons: wrong.length ? [main('Go over the mistakes', () => practice(exam, wrong)), other('Done', leave)] : [main('Done', leave)],
    }),
  ]);
}

/* ---------- Its page ---------- */
const page = h('div', { class: 'page module sides' });
export function examScreen(key: string) {
  const exam = examOf(key)!;
  const marks = now(exam);
  const list = scores(exam, marks);
  const total = questionsIn(exam).length;
  const weak = weakest(exam, marks);
  const best = bestOf(marks);
  const few = (topic?: Topic) => practice(exam, some(exam, marks, TEN, topic));
  const answered = marks.open?.asked.filter((a) => a.pick !== undefined).length ?? 0;
  page.replaceChildren(
    h(
      'div',
      { class: 'col stay' },
      h(
        'div',
        { class: 'top' },
        h('div', null, h('p', { class: 'soft' }, 'Exam practice'), h('h1', { tabindex: '-1' }, exam.name)),
        h('div', { class: 'bared' }, h('p', { class: 'soft' }, `${marks.right.size} of ${many(total, 'question')} right so far`), bar(marks.right.size, total)),
      ),
      h('button', { type: 'button', class: 'end ready', onclick: () => few() }, h('span', { class: 'soft' }, 'With the reasons right away'), h('span', { class: 'big' }, 'Ten questions'), h('span', { class: 'soft' }, marks.wrong.size ? 'What you got wrong, and some new ones' : 'From all topics')),
      h(
        'section',
        { class: 'block' },
        h('h2', null, 'Full exam'),
        h('p', { class: 'soft' }, marks.open ? `You’re at ${answered} of ${marks.open.asked.length}, with ${many(Math.max(0, Math.ceil(exam.minutes - marks.open.used / 60)), 'minute')} left.` : `${exam.size} questions in ${exam.minutes} minutes, as in the real one. You see the answers at the end, and the clock stops when you close it.`),
        h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => sit(exam) }, marks.open ? 'Go on' : 'Start the clock')),
        marks.sat.length > 0 && h('ul', null, [...marks.sat].reverse().slice(0, 5).map((s) => h('li', null, h('span', null, nice(s.on, { month: 'long', day: 'numeric' }), s === best && marks.sat.length > 1 && h('small', { class: 'soft' }, 'Your best')), h('span', null, `${s.right} of ${s.of}`)))),
      ),
    ),
    h(
      'div',
      { class: 'col' },
      h(
        'section',
        { class: 'block' },
        h('h2', null, 'By topic'),
        h('p', { class: 'soft' }, `Aim for ${AIM * 100}% in each one before you book it.`),
        h(
          'ul',
          { class: 'scores' },
          list.map((s) =>
            h(
              'li',
              null,
              h('button', { type: 'button', class: 'name bared', onclick: () => few(s.topic) }, h('span', null, s.topic.name), h('small', { class: 'soft' }, `${s.topic.percent}% of the exam, `, s.asked ? `${s.right} of ${s.asked} right${s.asked < s.of ? `, ${s.of - s.asked} new` : ''}` : many(s.of, 'question')), s.topic === weak && h('small', { class: 'tag' }, 'Start here'), bar(s.right, s.of), icon('next')),
            ),
          ),
        ),
      ),
      h('section', { class: 'block' }, h('h2', null, 'About these questions'), h('p', null, ...inline(exam.text)), h('p', { class: 'soft' }, ...inline(exam.pass)), exam.guide && links([exam.guide])),
    ),
  );
  return page;
}
