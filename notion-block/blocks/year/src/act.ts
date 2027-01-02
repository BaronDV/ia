/** Doing today's thing, wherever it's shown. */
import { toast } from '../../today/src/ui';
import { goalsIn, type Category, type Today } from './categories';
import { addStep, changeItem, finishStep, goals, removeStep } from './data';
import { quietly, stepSheet, whenDue } from './steps';
import { itemSheet } from './trips';

export type Act = Extract<Today, { kind: 'step' | 'item' | 'idea' }>;
export const actOf = (t: Today): Act | null => (t.kind === 'step' || t.kind === 'item' || t.kind === 'idea' ? t : null);
export function finish(act: Act, today: string) {
  if (act.kind === 'step') quietly(finishStep(act.step, true));
  else if (act.kind === 'item') quietly(changeItem(act.item, { done: true }));
  // An idea you did becomes a step that is done.
  const made = act.kind === 'idea' ? addStep({ name: act.says, goal: act.goal.id, due: today, done: true, doneOn: today }) : null;
  if (made) quietly(made);
  const undo = () => (act.kind === 'step' ? finishStep({ ...act.step, done: true }, false) : act.kind === 'item' ? changeItem({ ...act.item, done: true }, { done: false }) : made!.then(removeStep));
  toast('Done', 'Undo', () => quietly(undo()));
}
export const edit = (act: Act) => (act.kind === 'step' ? stepSheet(act.goal, act.step) : act.kind === 'item' ? itemSheet(act.trip, act.item) : stepSheet(act.goal, null, act.says));
/** What it belongs to, and by when. */
export function note(act: Act, c: Category, today: string) {
  if (act.kind === 'idea') return 'Just an idea';
  const [where, due] = act.kind === 'item' ? [act.trip.name, act.item.due] : [goalsIn(c, goals(), today).length > 1 ? act.goal.name : '', act.step.due];
  return [where, whenDue(due)].filter(Boolean).join(' · ');
}
