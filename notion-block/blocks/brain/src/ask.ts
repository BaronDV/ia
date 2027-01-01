/** Ask: a question to your notes, or a quiz on a topic. */
import { h, icon } from '../../today/src/dom';
import { message } from '../../today/src/ui';
import type { Answer } from '../../../src/prompts';
import { readNote, render } from './app';
import { notes, state } from './data';
import { LIMIT, ask, canHelp, creditsUsed, leftOver } from './helper';
import { kept } from './kept';
import { parse } from './markdown';
import { named, noteRow } from './note';
import { draw } from './read';
import { about } from './rules';
import { from, hint } from './steps';
import { startQuiz, waiting } from './study';

type Asked = { question: string; reply?: Answer; problem?: string };
/** Newest first. They stay until you leave. */
const asked: Asked[] = [];

const input = h('textarea', { id: 'question', rows: 1, maxlength: 1000, enterkeyhint: 'send', placeholder: 'Type a question', 'aria-labelledby': 'ask-notes' });
input.value = kept.get<string>('question') ?? '';
const send = h('button', { type: 'button', class: 'log', 'aria-label': 'Ask', onclick: () => question(input.value) }, icon('next'));
const ideas = h('div', { class: 'chips', role: 'group', 'aria-label': 'Ideas to ask' }, ['What did I learn this week?', 'What am I still stuck on?'].map((q) => h('button', { type: 'button', onclick: () => question(q) }, q)));
const answers = h('div', { class: 'stack' });
const quiz = h('section', { class: 'block' });
const used = h('section', { class: 'block' });
const page = h('div', { class: 'page asking' }, h('div', { class: 'capture' }, h('h1', { id: 'ask-notes' }, 'Ask your notes'), h('div', { class: 'write' }, input, send), ideas), answers, quiz, used);

const follow = () => {
  send.hidden = !input.value.trim();
  kept.set('question', input.value.trim() ? input.value : null);
};
input.addEventListener('input', follow);
input.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  question(input.value);
});
function wait(one: Asked, reply: Promise<Answer>) {
  asked.unshift(one);
  reply
    .then((found) => (one.reply = found))
    .catch((error) => (one.problem = message(error)))
    .finally(render);
  render();
}
function question(text: string) {
  const words = text.trim();
  if (!words || asked.some((a) => !a.reply && !a.problem)) return;
  input.value = '';
  follow();
  wait({ question: words }, ask<Answer>('ask', '', { question: words }));
}

function answer(one: Asked) {
  const used = named(one.reply?.notes ?? []);
  return h(
    'section',
    { class: 'block said' },
    h('h2', null, one.question),
    !one.reply && !one.problem && h('div', null, h('p', { class: 'soft', role: 'status' }, 'Reading your notes. This can take up to a minute.'), waiting()),
    one.problem && h('p', { class: 'soft', role: 'alert' }, one.problem),
    one.problem && h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => (asked.splice(asked.indexOf(one), 1), question(one.question)) }, 'Try again')),
    one.reply && h('div', { class: 'text', role: 'status' }, ...draw(parse(one.reply.answer), { name: (id) => named([id])[0]?.name, go: readNote })),
    used.length > 0 && h('div', null, h('p', { class: 'small soft' }, 'From these notes'), h('ul', null, used.map((n) => noteRow(n, from(n))))),
  );
}
export function aiScreen() {
  const left = leftOver();
  if (left) wait({ question: left.question }, left.reply as Promise<Answer>);
  follow();
  const busy = asked.some((a) => !a.reply && !a.problem);
  send.disabled = busy;
  ideas.hidden = asked.length > 0;
  answers.hidden = !asked.length;
  answers.replaceChildren(...(asked.length ? [...asked.map(answer), hint('Answers come from your notes, and can still be wrong.')] : []));
  const topics = state.topics.map((t) => ({ ...t, notes: about(notes(), t.id) })).filter((t) => t.notes.length);
  quiz.hidden = !topics.length;
  quiz.replaceChildren(h('h2', null, 'Take a quiz'), h('p', { class: 'soft' }, 'Five questions from your own notes.'), h('div', { class: 'chips' }, topics.map((t) => h('button', { type: 'button', 'aria-label': `Quiz me on ${t.name}`, onclick: () => startQuiz(t.notes) }, t.name))));
  const spent = creditsUsed();
  used.replaceChildren(
    h('div', { class: 'head' }, h('h2', null, 'This month'), h('p', { class: 'soft' }, `${spent} of ${LIMIT}`)),
    h('div', { class: 'line', role: 'img', 'aria-label': `${spent} of ${LIMIT} credits used` }, h('b', { style: `width:${Math.min(100, (spent / LIMIT) * 100)}%` })),
    h('p', { class: 'soft' }, 'Notion AI credits this app used. The agent pauses at its limit.'),
  );
  if (!canHelp) page.replaceChildren(h('h1', null, 'Ask your notes'), h('p', { class: 'soft' }, 'The AI isn’t connected yet.'));
  return page;
}
