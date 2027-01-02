/** The first time, and every Sunday: a few questions about the goals and the week. */
import { nice, today } from '../../today/src/dates';
import { h } from '../../today/src/dom';
import { amountBox } from '../../money/src/add';
import { money } from '../../money/src/sums';
import { choice, toast, valid } from '../../today/src/ui';
import { goals, help, known, logOf, reviewOf, savingNames, saveReview, setCounts, setTarget, steps, theirGoal, theirSteps, who, world } from './data';
import { begin, main, next, type Screen } from './flow';
import { add } from '../../today/src/dates';
import { categoryOf, gentle } from './categories';
import { begun, countsOf, disagree, weekSays, type Goal, type World } from './goals';
import { daysSay } from './gym';
import { askStep, quietly, whenDue } from './steps';

const hint = (words: string) => h('p', { class: 'soft' }, words);
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Which savings in the expenses app fill in this goal, and whose goal it is. */
function askSavings(goal: Goal, when?: () => boolean): Screen {
  return {
    ...(when && { when }),
    show() {
      const now = countsOf(goal, savingNames());
      const BY_HAND = 'I’ll add it here myself';
      const from = choice('Which savings count?', 'from', [...savingNames(), BY_HAND].map((name) => [name, name]), now.from === 'saving' ? now.name : BY_HAND);
      const whose = choice('Whose goal is it?', 'whose', [['mine', 'Mine'], ['ours', 'Ours together']], now.joint ? 'ours' : 'mine');
      const says = h('p', { class: 'soft', role: 'status' });
      const suit = () => (says.textContent = whose.value === 'ours' ? 'What you both put in counts as one total.' : '');
      whose.onchange(suit);
      suit();
      return {
        heading: goal.name,
        body: [hint(savingNames().length ? 'When you tick these savings in your expenses, they count here too.' : 'Add savings to your plan in your expenses, and they can count here too.'), from.el, whose.el, says],
        buttons: [main('Next', next)],
        keep() {
          const byHand = from.value === BY_HAND;
          quietly(setCounts(goal, { from: byHand ? 'log' : 'saving', joint: whose.value === 'ours', name: byHand ? '' : from.value }));
        },
      };
    },
  };
}

/** Later on, from the goal itself. */
export const changeSavings = (goal: Goal) => begin([askSavings(goal)]);

/** Looks back on a week, and plans the next one. */
export function startCheckIn(mon: string) {
  const box = (key: 'well' | 'blocked' | 'focus', heading: string, note: string): Screen => ({
    show() {
      const el = h('textarea', { class: 'answer', rows: 3, maxlength: 1500, 'aria-label': heading });
      el.value = reviewOf(mon)?.[key] ?? '';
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
          if (value !== (reviewOf(mon)?.[key] ?? '')) quietly(saveReview(mon, { [key]: value }));
        },
      };
    },
  });
  // Only the goals you've begun. A goal that waits isn't behind.
  const k = known();
  const all = goals().filter((g) => g.end >= today() && (begun([g], steps(), today()).length || logOf(g.id).length));
  // Without a gym plan, what you did is enough.
  const says = (g: Goal, w: World) => {
    if (categoryOf(g) !== 'gym' || !gentle(k)) return weekSays(g, w, mon);
    const days = new Set(logOf(g.id).map((e) => e.day).filter((d) => d >= mon && d <= add(mon, 6))).size;
    return days ? daysSay(days, days) : 'A quiet week';
  };
  begin(
    [
      {
        show() {
          const w = world();
          const done = steps().filter((s) => s.done && s.doneOn >= mon).length;
          return {
            above: `Week of ${nice(mon)}`,
            heading: done ? `You finished ${many(done, 'step')}.` : 'How was your week?',
            body: [all.length ? h('ul', { class: 'weekly' }, all.map((g) => h('li', null, h('span', null, g.name), h('span', { class: 'soft' }, says(g, w))))) : hint('Nothing to look back on yet. This is where it starts.')],
            buttons: [main('Next', next)],
          };
        },
      },
      box('well', 'What went well?', 'Even something small.'),
      box('blocked', 'What got in the way?', 'Naming it makes it easier to plan around.'),
      ...begun(all, steps(), today()).map((goal) => askStep(goal, 'This one needs a next step')),
      {
        when: () => !!disagree(world()),
        show() {
          const { mine, theirs } = disagree(world())!;
          const amount = amountBox('target', 'Your goal together', null, false);
          const say = (name: string, target: number) => h('li', null, h('span', null, name), h('span', { class: 'soft' }, money(Math.round(target * 100))));
          return {
            above: mine.name,
            heading: 'Agree on one number',
            body: [hint('You’re saving together, with two different targets. Pick one for both of you.'), h('ul', { class: 'weekly' }, say('You', mine.target), say(who.other || 'The other one', theirs.target)), amount.el],
            buttons: [main('Next', next)],
            keep() {
              amount.check();
              if (!valid(amount.input)) return false;
              if (amount.value) quietly(setTarget(mine, theirs, amount.value / 100));
            },
          };
        },
      },
      {
        when: () => !!help() || theirSteps().length > 0,
        show() {
          const name = who.other || 'The other one';
          const ahead = theirSteps().sort((a, b) => (a.due || '9').localeCompare(b.due || '9')).slice(0, 8);
          return {
            above: 'Look at this one together',
            heading: `${name}’s week ahead`,
            body: [ahead.length ? h('ul', { class: 'weekly' }, ahead.map((s) => h('li', null, h('span', null, s.name, h('small', { class: 'soft' }, theirGoal(s.goal))), h('span', { class: 'soft' }, whenDue(s.due))))) : hint(`${name} hasn’t written any steps yet.`), help() && h('div', { class: 'quote' }, h('p', { class: 'small soft' }, `How ${name} said you can help`), h('p', { class: 'why' }, help()))],
            buttons: [main('Next', next)],
          };
        },
      },
      box('focus', 'What matters most next week?', 'You’ll see it on your page every day.'),
      { show: () => ({ heading: 'That’s your week.', body: [h('p', { class: 'lead' }, 'See you next Sunday.')], buttons: [main('Done', next)] }) },
    ],
    // A check-in without a word still counts as done.
    () => {
      if (!reviewOf(mon)) quietly(saveReview(mon, { focus: '' }));
      toast('Check-in saved');
    },
  );
}
