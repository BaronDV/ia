/** The gym: which session is next, what you lifted last time, and a gentler way without a plan. No screens and no saving. */
import { add, diff, nice } from '../../today/src/dates';

/** A line of the plan, something else that counts, one exercise done on a day, or a whole session. */
export type GymRow = { id: string; name: string; kind: string; session: string; order: number; sets: number; reps: string; /** In kilos. */ weight: number; day: string; how: string; made: string };
export const EXERCISE = 'Exercise';
export const ACTIVITY = 'Activity';
export const LIFT = 'Lift';
export const SESSION = 'Session';

export const planned = (rows: GymRow[], session: string) => rows.filter((r) => r.kind === EXERCISE && r.session === session).sort((a, b) => a.order - b.order || a.made.localeCompare(b.made));
export const sessions = (rows: GymRow[]) => [...new Set(rows.filter((r) => r.kind === EXERCISE && r.session).map((r) => r.session))].sort();
export const activities = (rows: GymRow[]) => rows.filter((r) => r.kind === ACTIVITY).sort((a, b) => a.order - b.order);
const newest = (rows: GymRow[]) => [...rows].sort((a, b) => b.day.localeCompare(a.day) || b.made.localeCompare(a.made));
const finished = (rows: GymRow[]) => newest(rows.filter((r) => r.kind === SESSION && r.day));
export const sessionOn = (rows: GymRow[], day: string) => finished(rows).find((r) => r.day === day);
export const howMany = (rows: GymRow[]) => finished(rows).length;

/** They go round in order, from the last one you finished. */
export function upNext(rows: GymRow[], before = '9') {
  const all = sessions(rows);
  const last = finished(rows).find((r) => r.day < before);
  return last ? (all[(all.indexOf(last.session) + 1) % all.length] ?? '') : (all[0] ?? '');
}
export type GymDay = { session: string; /** Started today, and not finished yet. */ open: boolean; done: boolean; rest: boolean; says: string };
/** Any days of the week, in order, with a rest day after each session. */
export function gymDay(rows: GymRow[], today: string): GymDay {
  const done = sessionOn(rows, today);
  if (done) return { session: done.session, open: false, done: true, rest: false, says: `Session ${done.session} done` };
  const begun = newest(rows.filter((r) => r.kind === LIFT && r.day === today))[0];
  const session = begun?.session || upNext(rows);
  const rest = !begun && !!sessionOn(rows, add(today, -1));
  return { session, open: !!begun, done: false, rest, says: begun ? `Session ${session}, halfway` : rest ? `Rest day, then session ${session}` : `Session ${session} is next` };
}
export const liftsOn = (rows: GymRow[], day: string) => rows.filter((r) => r.kind === LIFT && r.day === day);
export const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** What you lifted before that day, the newest first. */
export const history = (rows: GymRow[], name: string, before = '9') => newest(rows.filter((r) => r.kind === LIFT && same(r.name, name) && r.day < before && r.weight > 0));
export const lastWeight = (rows: GymRow[], name: string, before: string) => history(rows, name, before)[0]?.weight ?? 0;
/** A day from the past week where you lifted, and never said the session was finished. */
export function unfinished(rows: GymRow[], today: string) {
  const lift = newest(rows.filter((r) => r.kind === LIFT && r.day < today && diff(today, r.day) <= 7)).find((r) => !sessionOn(rows, r.day));
  return lift ? { session: lift.session, day: lift.day } : null;
}
/** "3 × 10–12 · last time 20 kg". */
export const plan = (r: GymRow) => [r.sets > 0 ? `${r.sets} × ${r.reps}` : r.reps].filter(Boolean).join(' ');
/** The first two times are for learning the machines. */
export const sets = (r: GymRow, rows: GymRow[]) => (howMany(rows) < 2 ? { ...r, sets: Math.min(r.sets, 2) } : r);

/* ---------- Without a plan ---------- */
/** Small enough to do today. Any of them counts as a day. */
export const SMALL = ['Walk for 10 minutes', 'Stretch during a show', 'Dance to two songs', 'Take the stairs today', 'Go for a walk and a coffee', 'Ten slow squats while the water boils', 'Put on your shoes and see what happens'];
export const small = (today: string, turn: number, other = '') => {
  const all = [...SMALL, ...(other ? [`Go along with ${other}`] : [])];
  return all[(diff(today, '2027-01-01') + turn + all.length * 999) % all.length]!;
};
const KIND = ['That counts.', 'You showed up. That’s the hard part.', 'Your body says thank you.', 'Small is still something.', 'That’s one more than yesterday you.', 'Look at you go.'];
export const kindWords = (n: number) => KIND[n % KIND.length]!;
/** Only ever counts up. */
export const daysSay = (week: number, all: number) => (week ? `${week} ${week === 1 ? 'day' : 'days'} this week` : all ? `${all} ${all === 1 ? 'day' : 'days'} so far` : 'Any movement counts');
export const dayName = (day: string, today: string) => (diff(today, day) < 7 ? nice(day, { weekday: 'long' }) : nice(day));
