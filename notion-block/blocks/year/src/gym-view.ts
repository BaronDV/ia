/** The gym on screen: a session to tick off, or one small thing when there is no plan. */
import { isHabit } from '../../today/src/calc';
import { nice } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { openSheet, toast } from '../../today/src/ui';
import { gentle, todayIn, type Known } from './categories';
import { addLift, finishSession, gym, removeLift, setWeight } from './data';
import { logging, saved, sevenDays } from './goal-view';
import { measure, nearest } from './plans';
import { milestoneSheet, nextMilestone } from './milestones';
import { activities, dayName, gymDay, history, howMany, kindWords, lastWeight, liftsOn, plan, planned, sessions, sets, unfinished, type GymRow } from './gym';
import { quietly, tickMark } from './steps';
import type { Goal } from './goals';

const most = (goals: Goal[]) => goals.filter(isHabit).sort((a, b) => b.target - a.target);
/** The one the sessions count for: the habit you do most often. Another one is for sports. */
export const trains = (goals: Goal[]): Goal | undefined => most(goals)[0];

let day = '';
let chosen = '';
let anyway = false;
/** Kilos typed today, before or after the tick. */
const typed = new Map<string, string>();
const kilos = (text: string) => Math.max(0, Math.round((parseFloat(text.replace(',', '.')) || 0) * 100) / 100);
const kg = (n: number) => `${Math.round(n * 100) / 100} kg`;

function how(line: GymRow) {
  const before = history(gym(), line.name).slice(0, 5);
  openSheet(line.name, null, h('p', { class: 'lead' }, plan(line)), line.how && h('p', { class: 'pre' }, line.how), before.length > 0 && h('section', { class: 'block' }, h('h3', null, 'What you lifted'), h('ul', null, before.map((l) => h('li', null, h('span', null, nice(l.day, { weekday: 'short', month: 'short', day: 'numeric' })), h('span', { class: 'soft' }, kg(l.weight)))))));
}
function lifting(line: GymRow, session: string, today: string, redraw: () => void) {
  const rows = gym();
  const lift = liftsOn(rows, today).find((l) => l.name === line.name);
  const last = lastWeight(rows, line.name, today);
  const now = () => (typed.has(line.name) ? kilos(typed.get(line.name)!) : lift?.weight || last);
  const box = h('input', { class: 'kg', type: 'text', inputmode: 'decimal', maxlength: 6, autocomplete: 'off', 'aria-label': `${line.name}: kilos`, placeholder: last ? String(last) : 'kg', value: typed.get(line.name) ?? (lift?.weight ? String(lift.weight) : null) });
  box.addEventListener('input', () => typed.set(line.name, box.value));
  box.addEventListener('change', () => {
    if (box.value.trim()) typed.set(line.name, String(now()));
    else typed.delete(line.name);
    if (lift && now() !== lift.weight) quietly(setWeight(lift, now()));
  });
  // What changed while you typed shows once you're done typing.
  box.addEventListener('blur', () => setTimeout(redraw));
  box.addEventListener('keydown', (e) => e.key === 'Enter' && box.blur());
  const press = () => {
    (document.activeElement as HTMLElement | null)?.blur();
    quietly(lift ? removeLift(lift.id) : addLift(line, session, now()));
  };
  return h('li', { class: `task lift${lift ? ' over' : ''}` }, tickMark(line.id, line.name, !!lift, press), h('button', { type: 'button', class: 'name', 'aria-label': `How to: ${line.name}`, onclick: () => how(line) }, h('span', null, line.name), h('small', { class: 'soft' }, [plan(sets(line, rows)), last ? `last time ${kg(last)}` : ''].filter(Boolean).join(' · '))), box);
}
/** Your sessions, in order. */
function session(k: Known, goal: Goal | undefined, redraw: () => void) {
  const { today } = k.w;
  const at = gymDay(k.gym, today);
  const all = sessions(k.gym);
  const which = at.open || at.done ? at.session : all.includes(chosen) ? chosen : at.session;
  const late = unfinished(k.gym, today);
  const finish = (name: string, on: string) => {
    const made = finishSession(goal, name, on);
    quietly(made);
    chosen = '';
    toast(`Session ${name} done`, 'Undo', () => quietly(made.then((undo) => undo())));
  };
  if (at.done) return h('section', { class: 'block now' }, h('p', { class: 'big' }, `Session ${at.session} done`), h('p', { class: 'soft' }, 'Rest tomorrow. Then the next one.'));
  if (at.rest && !anyway) return h('section', { class: 'block now' }, h('p', { class: 'big' }, 'Rest day'), h('p', { class: 'soft' }, `Session ${at.session} is next, from tomorrow.`), h('div', { class: 'acts' }, h('button', { type: 'button', class: 'pill', onclick: () => ((anyway = true), redraw()) }, 'Go today anyway')));
  return h(
    'section',
    { class: 'block' },
    late && h('div', { class: 'late' }, h('p', null, `You started session ${late.session} on ${dayName(late.day, today)}.`), h('button', { type: 'button', class: 'pill', onclick: () => finish(late.session, late.day) }, 'Count it')),
    h('div', { class: 'head' }, h('h2', null, `Session ${which}`), !at.open && all.length > 1 && h('div', { class: 'swap', role: 'group', 'aria-label': 'Another session' }, all.map((name) => h('button', { type: 'button', 'aria-pressed': String(name === which), 'aria-label': `Session ${name}`, onclick: () => ((chosen = name), redraw()) }, name)))),
    howMany(k.gym) < 2 && h('p', { class: 'soft' }, 'Your first two times: light weights, to learn the machines.'),
    h('ul', null, planned(k.gym, which).map((line) => lifting(line, which, today, redraw))),
    h('div', { class: 'acts' }, h('button', { type: 'button', class: 'pill strong', onclick: () => finish(which, today) }, `Finish session ${which}`)),
  );
}
/** Something else that counts, such as a sport. */
function others(k: Known, goal: Goal | undefined, goals: Goal[]) {
  const all = activities(k.gym);
  if (!all.length || !goal) return logging(goals, k.w);
  const done = k.w.me.log.some((e) => e.goal === goal.id && e.day === k.w.today);
  return h('div', { class: 'chips logs' }, all.map((a) => h('button', { type: 'button', disabled: done, onclick: () => saved(goal, null, `${a.name}: logged`) }, icon(done ? 'tick' : 'plus'), done ? `${a.name}: done today` : `I played ${a.name.toLowerCase()}`)));
}
function calm(k: Known, goal: Goal | undefined, turn: number, another: () => void) {
  const now = todayIn('gym', k, turn);
  const so = goal ? measure(goal, k.w) : 0;
  return {
    side: now.done
      ? h('section', { class: 'block now' }, h('p', { class: 'big' }, now.says), h('p', { class: 'soft' }, kindWords(so)))
      : h('section', { class: 'block now' }, h('p', { class: 'big' }, now.says), h('p', { class: 'soft' }, 'Or anything else that moves you. It all counts.'), h('div', { class: 'acts' }, goal && h('button', { type: 'button', class: 'pill strong', onclick: () => saved(goal, null, 'Logged') }, 'I did it'), h('button', { type: 'button', class: 'pill', onclick: another }, 'Another idea'))),
    rest: goal && (nearest([goal], k.w) ? nextMilestone([goal]) : h('section', { class: 'block' }, h('h2', { class: 'label' }, 'A little reward'), h('p', null, 'Pick something nice for your first 5 days.'), h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => milestoneSheet(goal) }, 'Choose it')))),
  };
}
export function gymScreen(k: Known, goals: Goal[], turn: number, another: () => void, redraw: () => void) {
  if (day !== k.w.today) {
    day = k.w.today;
    chosen = '';
    anyway = false;
    typed.clear();
  }
  const [main, other] = most(goals);
  const week = main && sevenDays(main, k.w, true);
  if (gentle(k)) {
    const { side, rest } = calm(k, main, turn, another);
    return { side: [side], rest: [week, rest] };
  }
  return { side: [week], rest: [session(k, main, redraw), others(k, other ?? main, goals.filter((g) => g !== main))] };
}
