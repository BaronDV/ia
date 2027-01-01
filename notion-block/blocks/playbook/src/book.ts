/** What the playbook teaches. Your own goes in playbook.json, which stays out of Git. Without it, the made-up sample is used. */

/** Words, with the bold, code and links inside them as [what, words, address]. */
export type Text = string | (string | ['b' | 'i' | 'code' | 'a', Text, string?])[];
/** `out` is what it prints. `ran` is false when nobody could run it, and then it says so. */
export type Sample = { file: string; lang: string; text: string; out?: string; ran?: false };
export type Link = { name: string; url: string; note?: string };
export type Check = { id: string; text: Text };
/** Something to do, or a question, as one step of a chapter. `id` is how it's remembered: never change one, or its tick is lost. */
type Choice = { text: Text; why: Text; right?: true };
/** `show` stands under the question, like code to read. With `choices` you pick one, and without them you answer out loud. */
export type Question = { ask: Text; show?: Piece[]; answer?: Text; choices?: Choice[]; /** What a strong answer has in it. */ points?: Text[]; interview?: true };
export type Step = { id: string } & (
  | { kind: 'idea'; name: string; text: Text; /** Behind "Show me". */ more?: Piece[]; /** The mistake people usually make. */ trap?: Text; source?: Link }
  | ({ kind: 'question' } & Question)
  /** Something that broke: what you see, a few questions, and what it was. */
  | { kind: 'case'; name: string; text: Text; show?: Piece[]; stages: Question[]; cause: Text; prevent: Text }
  | { kind: 'code'; sample: Sample }
  | { kind: 'exercise'; text: Text; /** The version of the big project this belongs to. */ version?: string; hint?: Text; answer?: Piece[]; /** How you know it's right. */ check?: Text }
);
export type Chapter = { name: string; intro?: Text; /** For after the rest of the module. */ deep?: true; steps: Step[] };
export type Module = {
  id: string;
  /** What its row in the list of courses starts with, like "M01". */
  label: string;
  name: string;
  phase: number;
  /** Hold here until it is really done. */
  gate?: true;
  why: Text;
  done: Text;
  chapters: Chapter[];
  notes?: Text[];
  links?: Link[];
};
/** Small pictures, drawn from data. Each one reads as words too. */
export type Picture =
  /** One thing after another. */
  | { kind: 'flow'; steps: { name: string; note?: string }[] }
  /** Names on the left, and what they point at: [name, place on the right]. */
  | { kind: 'points'; from: [string, number][]; to: string[] }
  /** Rows before and after something happened. */
  | { kind: 'change'; does: string; before: { head: string[]; rows: string[][] }; after: { head: string[]; rows: string[][] } }
  /** Who is busy when. A part is [how long, what], and waiting when there is nothing to say. */
  | { kind: 'time'; lanes: { name: string; parts: [number, string?][] }[] };
export type Piece =
  | ['h', Text]
  | ['p', Text]
  | ['note', Text]
  | ['ul', Text[]]
  | ['ol', Text[]]
  | ['table', string[], Text[][]]
  | ['checks', Check[]]
  | ['links', Link[]]
  | ['code', Sample]
  | ['picture', Picture];
/** Practice for an exam. Your answers are remembered by the ids of its questions, so never change one. */
export type Exam = {
  key: string;
  name: string;
  text: Text;
  guide?: Link;
  /** How many questions the real one has, and how long you get. */
  size: number;
  minutes: number;
  /** What is known about passing it. */
  pass: Text;
  /** What it asks about, and how much of it is about that. */
  topics: Topic[];
};
export type Topic = { key: string; name: string; percent: number; goals: Goal[] };
/** One thing you have to know, and the ideas that teach it. */
type Goal = { name: string; module: string; ideas: string[]; questions: (Question & { id: string; choices: Choice[] })[] };
export type Page = { id: string; name: string; text: Piece[] };
export type Book = {
  name: string;
  /** Something small to do every week, whatever module you're on. */
  habit: { name: string; note: string; links: Link[] };
  phases: { name: string; text: Text; tip?: Text }[];
  modules: Module[];
  /** The big project, one version at a time. */
  versions: { name: string; adds: Text; proves: string }[];
  /** Real dates that won't move. */
  stops: { name: string; when: string }[];
  /** The page with these goals also shows them in the plan. */
  pages: Page[];
  words: { name: string; text: Text }[];
  exams?: Exam[];
};

const files = import.meta.glob<Book>(['../playbook.json', '../sample.json'], { eager: true, import: 'default' });
export const book = files['../playbook.json'] ?? files['../sample.json']!;
export const moduleOf = (id: string) => book.modules.find((m) => m.id === id);
export const examOf = (key: string) => book.exams?.find((e) => e.key === key);
export const pageOf = (id: string) => book.pages.find((p) => p.id === id);

/** The words alone. */
export const plain = (text: Text): string => (typeof text === 'string' ? text : text.map((bit) => (typeof bit === 'string' ? bit : plain(bit[1]))).join(''));

/** The same words, starting with a capital. */
export const upper = (text: Text): Text => {
  if (typeof text === 'string') return text.charAt(0).toUpperCase() + text.slice(1);
  const [first, ...rest] = text;
  return typeof first === 'string' ? [upper(first) as string, ...rest] : text;
};

/** A step with its place: the chapter it's in, and if that is for later. */
export type Placed = Step & { chapter: Chapter; deep: boolean };
const made = new Map<Module, Placed[]>();
export function stepsOf(m: Module) {
  if (!made.has(m)) made.set(m, m.chapters.flatMap((chapter) => chapter.steps.map((s): Placed => ({ ...s, chapter, deep: !!chapter.deep }))));
  return made.get(m)!;
}
/** Fine on a phone. Code and exercises need a keyboard. */
export const isReading = (s: Step) => s.kind !== 'code' && s.kind !== 'exercise';
export const nameOf = (s: Step): Text => (s.kind === 'question' ? s.ask : s.kind === 'code' ? fileOf(s.sample) : s.kind === 'exercise' ? s.text : s.name);
/** A file keeps its name. Anything else gets a capital. */
export const fileOf = (sample: { file: string }) => (/^[^\s]*[./_]/.test(sample.file) ? sample.file : (upper(sample.file) as string));

/* ---------- Looking something up ---------- */
export type Found = { kind: Step['kind'] | 'word' | 'page'; name: string; text: string; where: string; module?: Module; key?: string; page?: string };
const KIND = { idea: 'Idea', question: 'Question', case: 'Broken pipeline', code: 'Code', exercise: 'Exercise' };
const piecesIn = (pieces: Piece[] = []) => pieces.map(piece).join(' ');
const piece = (p: Piece): string => {
  if (p[0] === 'ul' || p[0] === 'ol') return p[1].map(plain).join(' ');
  if (p[0] === 'table') return p[2].flat().map(plain).join(' ');
  if (p[0] === 'checks') return p[1].map((c) => plain(c.text)).join(' ');
  if (p[0] === 'links') return p[1].map((l) => `${l.name} ${l.note ?? ''}`).join(' ');
  return p[0] === 'code' ? p[1].text : p[0] === 'picture' ? '' : plain(p[1]);
};
const question = (q: Question) => [plain(q.answer ?? ''), piecesIn(q.show), ...(q.choices ?? []).map((c) => `${plain(c.text)}. ${plain(c.why)}`), ...(q.points ?? []).map(plain)].join(' ').trim();
/** Every word in a step, also what opens with a tap. */
export const inside = (s: Step) => {
  if (s.kind === 'idea') return [plain(s.text), piecesIn(s.more), plain(s.trap ?? '')].join(' ').trim();
  if (s.kind === 'question') return question(s);
  if (s.kind === 'case') return [plain(s.text), ...s.stages.map((q) => `${plain(q.ask)} ${question(q)}`), plain(s.cause), plain(s.prevent)].join(' ');
  return s.kind === 'code' ? s.sample.text : [plain(s.hint ?? ''), piecesIn(s.answer)].join(' ').trim();
};
let all: Found[] | null = null;
function everything() {
  return (all ??= [
    ...book.words.map((w): Found => ({ kind: 'word', name: w.name, text: plain(w.text), where: 'Word' })),
    ...book.modules.flatMap((module) => stepsOf(module).map((s): Found => ({ kind: s.kind, name: plain(nameOf(s)), text: inside(s), where: `${KIND[s.kind]} in ${module.name}`, module, key: s.id }))),
    ...book.pages.map((p): Found => ({ kind: 'page', name: p.name, text: piecesIn(p.text), where: 'The plan', page: p.id })),
  ]);
}
/** A keyboard types straight quotes, and the text has curly ones. */
export const simple = (text: string) => text.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
/** Everything with all of these words in it. Names count more than text, and whole beginnings more than middles. */
export function find(query: string): Found[] {
  const words = simple(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const score = (f: Found) => {
    const [name, text] = [simple(f.name), simple(f.text)];
    let sum = 0;
    for (const word of words) {
      if (name === word) sum += 9;
      else if (name.split(/\W+/).some((w) => w.startsWith(word))) sum += 5;
      else if (name.includes(word)) sum += 3;
      else if (text.includes(word)) sum += 1;
      else return 0;
    }
    return sum;
  };
  return everything().map((f) => ({ f, sum: score(f) })).filter((x) => x.sum).sort((a, b) => b.sum - a.sum).map((x) => x.f);
}
