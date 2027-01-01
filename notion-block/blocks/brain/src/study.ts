/** What the AI does with your notes: a quiz, review cards, and a summary. Nothing it writes is saved until you say so. */
import { h } from '../../today/src/dom';
import { message, toast } from '../../today/src/ui';
import type { Card, Mark } from '../../../src/prompts';
import { quietly } from './app';
import { explainNote } from './data';
import { editor } from './editor';
import { ask } from './helper';
import { toMarkdown } from './markdown';
import { write } from './note';
import { WAITS, type Note } from './rules';
import { begin, box, end, hint, leave, main, many, next, other, quiet, type Step } from './steps';

/* ---------- Waiting for it ---------- */
/** Close a screen while the AI works, and the same request goes on. Opening it again costs nothing extra. */
const running = new Map<string, Promise<unknown>>();
function once<T>(key: string, run: () => Promise<T>) {
  const now = running.get(key) as Promise<T> | undefined;
  if (now) return now;
  const made = run();
  running.set(key, made);
  made.catch(() => running.delete(key));
  return made;
}
export const waiting = () => h('div', { class: 'wait', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
function think<T>(key: string, heading: string, run: () => Promise<T>, show: (result: T) => void) {
  const here = begin({ show: () => ({ heading, body: [hint('This can take up to a minute.'), waiting()], buttons: [] }) });
  once(key, run).then(
    (result) => here() && (running.delete(key), show(result)),
    (error) =>
      here() &&
      begin({ show: () => ({ heading: 'That didn’t work.', body: [h('p', { class: 'soft', role: 'alert' }, message(error))], buttons: [main('Try again', () => think(key, heading, run, show))] }) }),
  );
}
const nothing = (text: string) => begin({ show: () => ({ heading: 'Not enough in there yet.', body: [hint(text)], buttons: [main('OK', leave)] }) });

/* ---------- Quiz ---------- */
const MARKS: Record<Mark['mark'], string> = { right: 'Right', almost: 'Almost', no: 'Not yet' };
export function startQuiz(all: Note[]) {
  const ids = all.slice(0, 8).map((n) => n.id);
  think('quiz:' + ids, 'Writing your quiz.', () => ask<Card[]>('quiz', ids[0], { notes: ids }), (cards) => {
    if (!cards.length) return nothing('A few more sentences give the AI something to ask about.');
    const given = cards.map(() => '');
    const check = () =>
      think('mark:' + ids, 'Reading your answers.', () => ask<Mark[]>('mark', '', { given: cards.map((c, i) => ({ ...c, given: given[i] })) }), (marks) => results(cards, given, marks));
    begin(
      ...cards.map((card, i): Step => ({
        show() {
          const el = box('Your answer', given[i]!, { rows: 3 });
          const last = i === cards.length - 1;
          const go = main('', last ? () => ((given[i] = el.value.trim()), check()) : next);
          const label = () => (go.textContent = last ? 'Check my answers' : el.value.trim() ? 'Next' : 'Skip');
          el.addEventListener('input', label);
          label();
          return { above: `Question ${i + 1} of ${cards.length}`, heading: card.question, body: [el], buttons: [go], keep: () => void (given[i] = el.value.trim()) };
        },
      })),
    );
  });
}
function results(cards: Card[], given: string[], marks: Mark[]) {
  const right = marks.filter((m) => m.mark === 'right').length;
  begin({
    show: () => ({
      heading: right === cards.length ? 'All of them right.' : `${right} of ${cards.length} right.`,
      body: [
        h('div', { class: 'steps', 'aria-hidden': 'true' }, marks.map((m) => h('i', { class: { right: 'on', almost: 'now', no: '' }[m.mark] }))),
        h(
          'ul',
          { class: 'marks' },
          cards.map((card, i) =>
            h(
              'li',
              null,
              h('p', { class: 'small soft' }, MARKS[marks[i]!.mark]),
              h('h2', null, card.question),
              marks[i]!.said && h('p', null, marks[i]!.said),
              h('details', null, h('summary', null, 'Compare the answers'), h('p', { class: 'small soft' }, 'Yours'), h('p', { class: 'pre' }, given[i] || 'You left this one empty.'), h('p', { class: 'small soft' }, 'From your notes'), h('p', { class: 'pre' }, card.answer)),
            ),
          ),
        ),
        hint('The AI can be wrong. Your note has the last word.'),
      ],
      buttons: [main('Done', leave)],
    }),
  });
}

/* ---------- Review cards ---------- */
export function startCards(n: Note) {
  think('cards:' + n.id, 'Looking for ideas to remember.', () => ask<Card[]>('cards', n.id), (cards) => {
    if (!cards.length) return nothing('The AI found nothing in this note to remember for years. You can still explain an idea yourself.');
    const made = new Set<number>();
    begin(
      ...cards.map((card, i): Step => ({
        when: () => !made.has(i),
        show() {
          const el = box('Your answer', '', { rows: 3, placeholder: 'In your own words' });
          const save = main('Save card', () => {
            made.add(i);
            quietly(explainNote(n, card.question, el.value.trim()));
            next();
          }) as HTMLButtonElement;
          const follow = () => (save.disabled = !el.value.trim());
          el.addEventListener('input', follow);
          follow();
          const look = quiet('See a suggestion', () => look.replaceWith(h('div', null, h('p', { class: 'small soft' }, 'The AI’s answer'), h('p', { class: 'why pre' }, card.answer))));
          return { above: `Idea ${i + 1} of ${cards.length}`, heading: card.question, body: [el, look], buttons: [save, other('Skip', next)] };
        },
      })),
      end(
        () => (made.size ? `${many(made.size, 'card')} saved.` : 'No cards this time.'),
        () => hint(made.size ? `They come back in ${WAITS[0]} days.` : 'Nothing was saved.'),
      ),
    );
  });
}

/* ---------- Summary ---------- */
export function startSummary(n: Note) {
  think('tidy:' + n.id, 'Reading your note.', () => ask<string[]>('tidy', n.id), (points) => {
    const space = editor([{ kind: 'head', text: 'Summary' }, ...points.map((text) => ({ kind: 'list' as const, text }))], 'Summary', 'A short summary');
    begin({
      show() {
        const problem = h('p', { class: 'bad', role: 'alert' });
        const go = main('Save it above the note', async () => {
          const text = toMarkdown(space.lines());
          if (!text) return leave();
          go.disabled = true;
          go.textContent = 'Saving…';
          problem.textContent = '';
          try {
            await write(n.id, 'add', { text, top: true });
            leave();
            toast('Saved above your text');
          } catch (error) {
            problem.textContent = message(error);
            go.disabled = false;
            go.textContent = 'Save it above the note';
          }
        }) as HTMLButtonElement;
        return { heading: 'Here’s a short version.', body: [hint('Change anything you like. Your own text stays as it is.'), space.el, problem], buttons: [go, quiet('Don’t save', leave)] };
      },
    });
  });
}
