/** All modules, and everything in one of them. */
import { nice } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { message, toast } from '../../today/src/ui';
import { goTo, quietly } from './app';
import { book, isReading, moduleOf, nameOf, plain, stepsOf, upper, type Module, type Step } from './book';
import { all, canOpen, openNotes, reopen, tick } from './data';
import { bar, finishing, learn, many, open, part, sitting } from './lesson';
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
    const says = finished(now, m) ? 'Finished' : begun(now, m) ? `${p.done} of ${p.all}` : m.when;
    return h('li', null, h('button', { type: 'button', class: `name bared ${m === next ? 'next' : ''}`, onclick: () => goTo({ show: 'module', id: m.id }) }, h('span', null, m.name), h('small', { class: 'soft' }, `${m.label} · ${says}`), bar(finished(now, m) ? 1 : p.done, finished(now, m) ? 1 : p.all)));
  };
  const done = book.modules.filter((m) => finished(now, m)).length;
  list.replaceChildren(
    h('div', null, h('h1', { tabindex: '-1' }, 'Lessons'), h('p', { class: 'soft' }, `${done} of ${many(book.modules.length, 'module')} finished`)),
    ...book.phases.map((phase, i) =>
      h(
        'section',
        { class: 'block phase' },
        h('div', { class: 'block' }, h('p', { class: 'small soft' }, phase.when), h('h2', null, phase.name), h('p', { class: 'soft' }, ...inline(phase.text))),
        h('div', { class: 'block' }, h('ul', null, book.modules.filter((m) => m.phase === i).map(row)), phase.tip && h('div', { class: 'callout' }, h('p', null, ...inline(phase.tip)))),
      ),
    ),
  );
  return list;
}

/* ---------- One of them ---------- */
const label = { idea: 'Ideas', question: 'Check yourself', code: 'Type this yourself', exercise: 'Exercises' };
/** Ticks. The circle marks it, and the words open it. */
export function stepList(m: Module, steps: Step[], building = false) {
  return h(
    'ul',
    { class: 'ticks' },
    steps.map((s) => {
      const on = has(all(), m.id, s.key);
      const words = plain(nameOf(s));
      const set = (to: boolean) => quietly(tick(m, [s.key], to, isReading(s) ? 'learn' : s.kind === 'exercise' && s.version ? 'build' : 'practice'));
      const text = [...inline(nameOf(s)), s.kind === 'exercise' && s.version && h('small', { class: 'tag' }, building ? 'Your project' : `Project ${s.version}`)].filter((x): x is string | HTMLElement => !!x);
      return h('li', { class: on && 'over' }, check(words, on, set), s.kind === 'exercise' ? h('div', { class: 'name' }, ...text) : h('button', { type: 'button', class: 'name', onclick: () => open(m, s.key) }, ...text, icon('next')));
    }),
  );
}
/** Groups you have opened stay open while the page changes. */
const opened = new Set<string>();
function group(m: Module, kind: Step['kind'], deep = false) {
  const steps = stepsOf(m).filter((s) => s.kind === kind && s.deep === deep);
  if (!steps.length) return [];
  const rest = steps.filter((s) => !has(all(), m.id, s.key));
  const id = `${m.id}-${kind}-${deep}`;
  const el = h(
    'details',
    { class: 'group', open: opened.has(id) },
    h('summary', null, h('span', null, label[kind]), h('small', { class: 'soft' }, rest.length ? `${steps.length - rest.length} of ${steps.length}` : 'Done')),
    stepList(m, steps),
    rest.length > 1 && h('button', { type: 'button', class: 'quiet', 'aria-label': `Tick all: ${label[kind]}${deep ? ', deeper' : ''}`, onclick: () => tickAll(m, rest) }, isReading(steps[0]!) ? 'I know all of these' : 'I’ve done all of these'),
  );
  el.addEventListener('toggle', () => (el.open ? opened.add(id) : opened.delete(id)));
  return [el];
}
function tickAll(m: Module, steps: Step[]) {
  const keys = steps.map((s) => s.key);
  quietly(tick(m, keys, true));
  toast(`${many(keys.length, 'tick')} added`, 'Undo', () => quietly(tick(m, keys, false)));
}
const KINDS = ['idea', 'question', 'code', 'exercise'] as const;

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
  const unread = left(now, m, (s) => !s.deep && isReading(s));
  const deepUnread = m.deeper ? sitting(m, true).length : 0;
  const d = part(m, true);
  const about = h(
    'div',
    { class: 'col stay' },
    h(
      'div',
      { class: 'top' },
      h('div', null, h('p', { class: 'soft' }, `${m.label} · ${m.when} · ${many(m.hours, 'hour')}`), h('h1', { tabindex: '-1' }, m.name)),
      h('div', { class: 'bared' }, h('p', { class: 'soft' }, `${p.done} of ${many(p.all, 'step')}`), bar(p.done, p.all)),
      unread.length > 0 && h('div', null, h('button', { type: 'button', class: 'pill strong', onclick: () => learn(m) }, p.done ? 'Continue' : 'Start')),
    ),
    h('section', { class: 'block' }, h('h2', null, 'Why it matters'), h('p', { class: 'why' }, ...inline(m.why))),
  );
  const steps = h(
    'div',
    { class: 'col' },
    h('section', { class: 'groups', 'aria-label': 'Steps' }, ...KINDS.flatMap((kind) => group(m, kind))),
    ...(m.notes ?? []).map((note) => h('div', { class: 'callout' }, h('p', null, ...inline(note)))),
    ending(m),
    ...(m.deeper
      ? [
          h(
            'section',
            { class: 'block' },
            h('div', { class: 'head' }, h('h2', null, 'Going deeper'), h('p', { class: 'soft' }, `${d.done} of ${d.all}`)),
            h('p', null, ...inline(m.deeper.intro)),
            h('p', { class: 'soft' }, `About ${many(m.deeper.hours, 'hour')}, whenever it suits you.`),
            deepUnread > 0 && h('div', null, h('button', { type: 'button', class: 'pill', 'aria-label': 'Start going deeper', onclick: () => learn(m, true) }, d.done ? 'Continue' : 'Start')),
            h('div', { class: 'groups' }, ...KINDS.flatMap((kind) => group(m, kind, true))),
            m.deeper.more && h('p', { class: 'soft' }, ...inline(m.deeper.more)),
          ),
        ]
      : []),
    ...(m.links?.length ? [h('section', { class: 'block' }, h('h2', null, 'Resources'), links(m.links))] : []),
    ...(canOpen(m) ? [h('button', { type: 'button', class: 'invite', onclick: () => void openNotes(m).catch((error) => toast(message(error))) }, 'My notes on this module', h('span', { class: 'soft' }, 'Opens its page in Notion'))] : []),
  );
  page.replaceChildren(about, steps);
  return page;
}
