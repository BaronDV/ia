/** All modules, and everything in one of them. */
import { nice } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { message, toast } from '../../today/src/ui';
import { goTo, quietly } from './app';
import { book, isReading, moduleOf, nameOf, plain, stepsOf, upper, type Chapter, type Module, type Placed, type Step } from './book';
import { all, canOpen, openNotes, reopen, tick } from './data';
import { bar, finishing, learn, many, open, part, partOf } from './lesson';
import { inline, links } from './rich';
import { begun, dueOn, finished, has, left, reading, rowOf } from './rules';

/** A circle to tick, with its words next to it. */
export const check = (label: string, on: boolean, set: (on: boolean) => void) =>
  h('button', { type: 'button', class: `check ${on ? 'on' : ''}`, role: 'checkbox', 'aria-checked': String(on), 'aria-label': label, onclick: () => set(!on) }, h('i', null, on && icon('tick')));

/* ---------- All of them ---------- */
const list = h('div', { class: 'page' });
export function lessonsScreen() {
  const now = all();
  const next = reading(now);
  const row = (m: Module) => {
    const p = part(m);
    const says = finished(now, m) ? 'Finished' : begun(now, m) ? `${p.done} of ${p.all}` : m === next ? 'Next' : 'Later';
    return h('li', null, h('button', { type: 'button', class: `name bared ${m === next ? 'next' : ''}`, onclick: () => goTo({ show: 'module', id: m.id }) }, h('span', null, m.name), h('small', { class: 'soft' }, `${m.label} · ${says}`), bar(finished(now, m) ? 1 : p.done, finished(now, m) ? 1 : p.all)));
  };
  const done = book.modules.filter((m) => finished(now, m)).length;
  list.replaceChildren(
    h('div', null, h('h1', { tabindex: '-1' }, 'Lessons'), h('p', { class: 'soft' }, `${done} of ${many(book.modules.length, 'module')} finished`)),
    ...book.phases.map((phase, i) =>
      h(
        'section',
        { class: 'block phase' },
        h('div', { class: 'block' }, h('p', { class: 'small soft' }, `Part ${i + 1}`), h('h2', null, phase.name), h('p', { class: 'soft' }, ...inline(phase.text))),
        h('div', { class: 'block' }, h('ul', null, book.modules.filter((m) => m.phase === i).map(row)), phase.tip && h('div', { class: 'callout' }, h('p', null, ...inline(phase.tip)))),
      ),
    ),
  );
  return list;
}

/* ---------- One of them ---------- */
const KIND: Record<Step['kind'], string> = { idea: '', question: 'Question', case: 'Something broke', code: 'Type this yourself', exercise: 'Exercise' };
const kindOf = (s: Step) => (s.kind === 'question' && s.interview ? 'Interview question' : s.kind === 'exercise' && s.version ? `Your project, ${s.version}` : KIND[s.kind]);
/** Ticks. The circle marks it, and the words open it. */
export function stepList(m: Module, steps: Placed[], among?: string[]) {
  return h(
    'ul',
    { class: 'ticks' },
    steps.map((s) => {
      const on = has(all(), m.id, s.id);
      const set = (to: boolean) => quietly(tick(m, [s.id], to, partOf(s)));
      const kind = kindOf(s);
      return h('li', { class: on && 'over' }, check(plain(nameOf(s)), on, set), h('button', { type: 'button', class: 'name', onclick: () => open(m, s.id, among) }, h('span', null, ...inline(nameOf(s))), kind && h('small', { class: s.kind === 'exercise' && s.version ? 'tag' : 'soft' }, kind), icon('next')));
    }),
  );
}
/** Chapters you have opened stay open while the page changes. */
const opened = new Set<string>();
function group(m: Module, chapter: Chapter) {
  const steps = stepsOf(m).filter((s) => s.chapter === chapter);
  const rest = steps.filter((s) => !has(all(), m.id, s.id));
  const unread = rest.filter(isReading);
  const at = m.chapters.indexOf(chapter) + 1;
  const id = `${m.id} ${at}`;
  const el = h(
    'details',
    { class: 'group', open: opened.has(id) },
    h('summary', null, h('span', null, `${at}. ${chapter.name}`), h('small', { class: 'soft' }, rest.length ? `${steps.length - rest.length} of ${steps.length}` : 'Done')),
    chapter.intro && h('p', { class: 'soft' }, ...inline(chapter.intro)),
    stepList(m, steps),
    unread.length > 1 && h('button', { type: 'button', class: 'quiet', 'aria-label': `I know all of this: ${chapter.name}`, onclick: () => tickAll(m, unread) }, 'I know all of this'),
  );
  el.addEventListener('toggle', () => (el.open ? opened.add(id) : opened.delete(id)));
  return el;
}
/** Only what you read. Practice counts once you've done it. */
function tickAll(m: Module, steps: Placed[]) {
  const ids = steps.map((s) => s.id);
  quietly(tick(m, ids, true));
  toast(`${many(ids.length, 'tick')} added`, 'Undo', () => quietly(tick(m, ids, false)));
}

function ending(m: Module) {
  const row = rowOf(all(), m.id);
  const extra = (key: string, name: string, note: string) => {
    const on = has(all(), m.id, key);
    return h('li', { class: on && 'over' }, check(name, on, (to) => quietly(tick(m, [key], to))), h('div', { class: 'name' }, name, h('small', { class: 'soft' }, note)));
  };
  const date = (day: string) => nice(day, { month: 'long', day: 'numeric' });
  const due = dueOn(row);
  const undo = () => {
    quietly(reopen(m));
    toast('Opened again');
  };
  return h(
    'section',
    { class: 'block' },
    h('h2', null, 'Done when'),
    h('p', { class: 'why' }, ...inline(upper(m.done))),
    ...(finished(all(), m)
      ? [
          h('p', { class: 'soft' }, [row?.first ? `Finished on ${date(row.first)}.` : 'Finished.', due && `Next review on ${date(due)}.`].filter(Boolean).join(' ')),
          h('h3', { class: 'small soft' }, 'To keep it'),
          h('ul', { class: 'ticks' }, extra('built', 'Rebuilt from blank', 'One sample in an empty file, without looking'), extra('taught', 'Taught it', 'Ten minutes to someone else, or one page')),
          h('div', null, h('button', { type: 'button', class: 'quiet', onclick: undo }, 'Not finished after all')),
        ]
      : [h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => finishing(m) }, 'I can do this'))]),
  );
}
const page = h('div', { class: 'page module sides' });
export function moduleScreen(id: string) {
  const m = moduleOf(id)!;
  const now = all();
  const p = part(m);
  const d = part(m, true);
  const unread = (deep: boolean) => left(now, m, (s) => s.deep === deep && isReading(s)).length > 0;
  const deep = m.chapters.filter((c) => c.deep);
  const about = h(
    'div',
    { class: 'col stay' },
    h(
      'div',
      { class: 'top' },
      h('div', null, h('p', { class: 'soft' }, `${m.label} · ${many(m.chapters.length, 'chapter')}`), h('h1', { tabindex: '-1' }, m.name)),
      h('div', { class: 'bared' }, h('p', { class: 'soft' }, `${p.done} of ${many(p.all, 'step')}`), bar(p.done, p.all)),
      unread(false) && h('div', null, h('button', { type: 'button', class: 'pill strong', onclick: () => learn(m) }, p.done ? 'Continue' : 'Start')),
    ),
    h('section', { class: 'block' }, h('h2', null, 'Why it matters'), h('p', { class: 'why' }, ...inline(m.why))),
  );
  const steps = h(
    'div',
    { class: 'col' },
    h('section', { class: 'groups', 'aria-label': 'Chapters' }, m.chapters.filter((c) => !c.deep).map((c) => group(m, c))),
    ...(m.notes ?? []).map((note) => h('div', { class: 'callout' }, h('p', null, ...inline(note)))),
    ending(m),
    ...(deep.length
      ? [
          h(
            'section',
            { class: 'block' },
            h('div', { class: 'head' }, h('h2', null, 'Going deeper'), h('p', { class: 'soft' }, `${d.done} of ${d.all}`)),
            h('p', { class: 'soft' }, 'Not needed to go on. Come back whenever it suits you.'),
            unread(true) && h('div', null, h('button', { type: 'button', class: 'pill', 'aria-label': 'Start going deeper', onclick: () => learn(m, true) }, d.done ? 'Continue' : 'Start')),
            h('div', { class: 'groups' }, deep.map((c) => group(m, c))),
          ),
        ]
      : []),
    ...(m.links?.length ? [h('section', { class: 'block' }, h('h2', null, 'Resources'), links(m.links))] : []),
    ...(book.exams ?? []).filter((e) => e.topics.some((t) => t.goals.some((g) => g.module === m.id))).map((e) => h('button', { type: 'button', class: 'invite', onclick: () => goTo({ show: 'exam', id: e.key }) }, 'Exam practice', h('span', { class: 'soft' }, e.name))),
    ...(canOpen(m) ? [h('button', { type: 'button', class: 'invite', onclick: () => void openNotes(m).catch((error) => toast(message(error))) }, 'My notes on this module', h('span', { class: 'soft' }, 'Opens its page in Notion'))] : []),
  );
  page.replaceChildren(about, steps);
  return page;
}
