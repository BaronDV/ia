/** Exam practice: what you got right, what to ask next, and how ready you are. No screens and no Notion here. */
import type { Exam, Topic } from './book';
import { rowOf, type All } from './rules';

/** A full exam you've handed in. */
export type Sat = { on: string; right: number; of: number };
/** One you're in the middle of. `pick` is the place of your choice, as the book has it. */
export type Open = { used: number; asked: { id: string; pick?: number }[] };
export type Marks = { right: Set<string>; wrong: Set<string>; sat: Sat[]; open?: Open };
export const rowKey = (exam: Exam) => `exam-${exam.key}`;

/* ---------- As words in the progress list ---------- */
/** `a1` was right the last time, and `!a1` wasn't. `@2027-01-31:36/45` is a full exam. `~600` is how many seconds you've used of an open one, and `?a1:2` what you picked in it. */
export function writeMarks({ right, wrong, sat, open }: Marks) {
  return [...right, ...[...wrong].map((id) => `!${id}`), ...sat.map((s) => `@${s.on}:${s.right}/${s.of}`), ...(open ? [`~${Math.round(open.used)}`, ...open.asked.map((a) => `?${a.id}:${a.pick ?? ''}`)] : [])];
}
export function readMarks(steps: string[] = []): Marks {
  const marks: Marks = { right: new Set(), wrong: new Set(), sat: [] };
  const open: Open = { used: 0, asked: [] };
  for (const step of steps) {
    const sat = /^@(\d{4}-\d\d-\d\d):(\d+)\/(\d+)$/.exec(step);
    const asked = /^\?([^:]+):(\d*)$/.exec(step);
    if (sat) marks.sat.push({ on: sat[1]!, right: Number(sat[2]), of: Number(sat[3]) });
    else if (asked) open.asked.push({ id: asked[1]!, ...(asked[2] && { pick: Number(asked[2]) }) });
    else if (/^~\d+$/.test(step)) open.used = Number(step.slice(1));
    else if (step.startsWith('!')) marks.wrong.add(step.slice(1));
    else if (/^\w+$/.test(step)) marks.right.add(step);
  }
  return open.asked.length ? { ...marks, open } : marks;
}
export const marksOf = (all: All, exam: Exam) => readMarks(rowOf(all, rowKey(exam))?.steps);
export const bestOf = (marks: Marks) => [...marks.sat].sort((a, b) => b.right / b.of - a.right / a.of)[0];
/** The newest answer counts. */
export function marked(marks: Marks, id: string, knew: boolean): Marks {
  const [right, wrong] = [new Set(marks.right), new Set(marks.wrong)];
  (knew ? wrong : right).delete(id);
  (knew ? right : wrong).add(id);
  return { ...marks, right, wrong };
}

/* ---------- Its questions ---------- */
export type Item = ReturnType<typeof questionsIn>[0];
const made = new Map<Exam, ReturnType<typeof list>>();
const list = (exam: Exam) => exam.topics.flatMap((topic) => topic.goals.flatMap((goal) => goal.questions.map((question) => ({ topic, goal, question, id: question.id }))));
export function questionsIn(exam: Exam) {
  if (!made.has(exam)) made.set(exam, list(exam));
  return made.get(exam)!;
}
const mix = <T>(all: T[]) => all.map((x) => ({ x, by: Math.random() })).sort((a, b) => a.by - b.by).map((x) => x.x);
/** What you got wrong, then what you haven't seen, then the rest. */
const rank = (marks: Marks, x: Item) => (marks.wrong.has(x.id) ? 0 : marks.right.has(x.id) ? 2 : 1);
/** A few to practice. At most half of them are ones you got wrong, as long as there are others. */
export function some(exam: Exam, marks: Marks, size: number, topic?: Topic) {
  const from = mix(questionsIn(exam).filter((x) => !topic || x.topic === topic));
  const [wrong, fresh, known] = [0, 1, 2].map((r) => from.filter((x) => rank(marks, x) === r)) as [Item[], Item[], Item[]];
  const first = wrong.splice(0, Math.ceil(size / 2));
  return mix([...first, ...fresh, ...wrong, ...known].slice(0, size));
}
/** As many from each topic as the real exam has, adding up to its size. */
export function shares(exam: Exam) {
  const all = exam.topics.map((topic) => ({ topic, exact: (topic.percent / 100) * exam.size }));
  const over = exam.size - all.reduce((sum, x) => sum + Math.floor(x.exact), 0);
  const up = new Set([...all].sort((a, b) => (b.exact % 1) - (a.exact % 1)).slice(0, over));
  return new Map(all.map((x) => [x.topic, Math.floor(x.exact) + (up.has(x) ? 1 : 0)]));
}
/** A whole exam. In each topic, it asks about every goal before it asks about one twice, and new questions come first. */
export function whole(exam: Exam, marks: Marks) {
  const size = shares(exam);
  return mix(
    exam.topics.flatMap((topic) => {
      const goals = mix(topic.goals).map((goal) => mix(questionsIn(exam).filter((x) => x.goal === goal)).sort((a, b) => (rank(marks, a) === 1 ? 0 : 1) - (rank(marks, b) === 1 ? 0 : 1)));
      const turns = Array.from({ length: Math.max(...goals.map((g) => g.length)) }, (_, i) => goals.flatMap((g) => g[i] ?? []));
      return turns.flat().slice(0, size.get(topic));
    }),
  );
}
export const isRight = (x: Item, pick?: number) => pick !== undefined && !!x.question.choices[pick]?.right;

/* ---------- How ready you are ---------- */
export type Score = { topic: Topic; right: number; asked: number; of: number };
export const scores = (exam: Exam, marks: Marks): Score[] =>
  exam.topics.map((topic) => {
    const ids = questionsIn(exam).filter((x) => x.topic === topic).map((x) => x.id);
    const right = ids.filter((id) => marks.right.has(id)).length;
    return { topic, right, asked: right + ids.filter((id) => marks.wrong.has(id)).length, of: ids.length };
  });
/** How much to have right in every topic before you book it. */
export const AIM = 0.8;
/** The topic that costs you most in the real exam, once you've answered enough to tell. */
export function weakest(exam: Exam, marks: Marks) {
  const low = scores(exam, marks).filter((s) => s.asked >= 3 && s.right / s.asked < AIM);
  return low.sort((a, b) => (1 - b.right / b.asked) * b.topic.percent - (1 - a.right / a.asked) * a.topic.percent)[0]?.topic;
}
