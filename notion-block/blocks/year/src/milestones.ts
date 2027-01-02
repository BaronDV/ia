/** Milestones: how far, and what you get for getting there. */
import { isMoney } from '../../today/src/calc';
import { today } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { choice, close, field, openSheet, removeButton, toast, valid } from '../../today/src/ui';
import { addStep, bringBack, changeStep, goals, removeStep, steps, world } from './data';
import { begin, leave, main } from './flow';
import { MILESTONE, running, type Goal, type Step } from './goals';
import { REWARDS, milestoneName, milestonesOf, nearest, suggest, type Mark } from './plans';
import { quietly } from './steps';

export function milestoneSheet(given: Goal | null, mark: Step | null = null) {
  const all = running(goals(), today()).filter((g) => given?.id === g.id || (!given && suggest(g, world()).length));
  const which = choice('For which goal?', 'which', all.map((g) => [g.id, g.name]), given?.id ?? all[0]?.id ?? '');
  const goal = () => all.find((g) => g.id === which.value)!;
  const far = h('div', null);
  let at: ReturnType<typeof choice>;
  const own = h('input', { id: 'at', type: 'number', inputmode: 'decimal', min: 1, step: 'any', placeholder: 'Or another number' });
  const draw = () => {
    const choices = mark ? [...new Set([mark.at, ...suggest(goal(), world())])].sort((a, b) => a - b) : suggest(goal(), world());
    at = choice('How far?', 'far', choices.map((n) => [String(n), milestoneName(goal(), n)]), String(mark?.at ?? choices[0] ?? ''));
    at.onchange(() => (own.value = ''));
    own.setAttribute('aria-label', isMoney(goal()) ? 'Another amount' : 'Another number');
    far.replaceChildren(at.el);
  };
  own.addEventListener('input', () => own.value && (at.value = ''));
  which.onchange(draw);
  draw();
  const reward = h('input', { id: 'reward', maxlength: 120, required: true, autocomplete: 'off', value: mark?.reward });
  const act = openSheet(
    mark ? 'Change this milestone' : 'A milestone and a reward',
    {
      label: 'Save',
      run() {
        reward.value = reward.value.trim();
        const number = Number(own.value) || Number(at.value);
        own.required = !at.value;
        if (!valid(own, reward) || !number) return;
        close();
        const values = { name: milestoneName(goal(), number), at: number, reward: reward.value };
        quietly(mark ? changeStep(mark, values) : addStep({ ...values, kind: MILESTONE, goal: goal().id }));
      },
    },
    !given && all.length > 1 && which.el,
    given && h('p', { class: 'soft' }, given.name),
    h('div', { class: 'field' }, far, own),
    field('What do you get for it?', reward),
    h('div', { class: 'chips ideas', role: 'group', 'aria-label': 'Ideas' }, REWARDS.map((idea) => h('button', { type: 'button', onclick: () => ((reward.value = idea), reward.focus({ preventScroll: true })) }, idea))),
    mark &&
      h('div', null, removeButton('Remove this milestone', 'Tap again to remove it', async () => {
        close();
        toast('Removed', 'Undo', () => quietly(bringBack(mark.id)));
        await removeStep(mark.id);
      })),
  );
  reward.addEventListener('keydown', (e) => e.key === 'Enter' && act?.click());
}
/** The ones of one goal, in its own window. */
export function milestoneList(goal: Goal) {
  const all = milestonesOf(steps(), goal.id);
  return h(
    'section',
    { class: 'block' },
    h('h3', null, 'Milestones'),
    all.length > 0 && h('ul', null, all.map((m) => h('li', { class: m.done ? 'over' : '' }, h('button', { type: 'button', class: 'name', 'aria-label': `Change ${milestoneName(goal, m.at)}`, onclick: () => milestoneSheet(goal, m) }, h('span', null, milestoneName(goal, m.at)), h('small', { class: 'soft' }, m.reward)), m.done && h('span', { class: 'got', role: 'img', 'aria-label': 'Reached' }, icon('tick'))))),
    h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => milestoneSheet(goal) }, 'Add a milestone')),
  );
}
export function nextMilestone() {
  const w = world();
  const all = running(goals(), w.today);
  const one = nearest(all, w);
  if (!all.length) return null;
  if (!one) return h('section', { class: 'block' }, h('h2', null, 'Next milestone'), h('p', { class: 'soft' }, 'Pick a point worth celebrating, and what you’ll get for it.'), h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => milestoneSheet(null) }, 'Add a milestone')));
  const { goal, mark, now } = one;
  return h(
    'section',
    { class: 'block' },
    h('h2', null, 'Next milestone'),
    h(
      'button',
      { type: 'button', class: 'next-mark', onclick: () => milestoneSheet(goal, mark) },
      h('span', { class: 'ring', style: `--full:${(now / mark.at) * 100}%`, 'aria-hidden': 'true' }),
      h('span', null, h('b', null, milestoneName(goal, mark.at)), h('span', { class: 'soft' }, goal.name), h('span', null, mark.reward)),
    ),
  );
}
/** The screen for a milestone you reached. */
export function celebrate({ goal, mark }: Mark) {
  begin([
    {
      show: () => ({
        above: goal.name,
        heading: `${milestoneName(goal, mark.at)}!`,
        body: [h('div', { class: 'party', 'aria-hidden': 'true' }, Array.from({ length: 24 }, (_, i) => h('i', { style: `--i:${i}` }))), h('p', { class: 'lead' }, 'You did it. You said you’d get:'), h('p', { class: 'prize' }, mark.reward)],
        buttons: [
          main('We celebrated', () => {
            quietly(changeStep(mark, { done: true, doneOn: today() }));
            leave();
          }),
          h('button', { type: 'button', class: 'pill', onclick: () => leave() }, 'Later'),
        ],
      }),
    },
  ]);
}
