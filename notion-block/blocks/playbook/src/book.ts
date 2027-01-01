/** What the playbook teaches. Your own goes in playbook.json, which stays out of Git. Without it, the made-up sample is used. */

/** Words, with the bold, code and links inside them as [what, words, address]. */
export type Text = string | (string | ['b' | 'i' | 'code' | 'a', Text, string?])[];
export type Sample = { file: string; lang: string; text: string };
export type Link = { name: string; url: string; note: string };
export type Check = { id: string; text: Text; /** The version of the big project this belongs to. */ version?: string };
type Part = { ideas: { name: string; text: Text }[]; code?: Sample[]; notes?: Text[]; exercises: Check[]; questions: { ask: Text; answer: Text }[]; links?: Link[] };
export type Module = Part & {
  id: string;
  /** What its row in the list of courses starts with, like "M01". */
  label: string;
  name: string;
  phase: number;
  hours: number;
  when: string;
  from: string;
  to: string;
  builds: string;
  /** Hold here until it is really done. */
  gate?: boolean;
  why: Text;
  done: Text;
  deeper?: Part & { hours: number; intro: Text; more?: Text };
};
export type Piece =
  | ['h', Text]
  | ['p', Text]
  | ['note', Text]
  | ['ul', Text[]]
  | ['ol', Text[]]
  | ['table', string[], Text[][]]
  | ['checks', Check[]]
  | ['links', Link[]]
  | ['code', Sample];
export type Page = { id: string; name: string; text: Piece[] };
export type Book = {
  name: string;
  /** Something small to do every week, whatever module you're on. */
  habit: { name: string; note: string; links: Link[] };
  phases: { name: string; when: string; text: Text; tip?: Text }[];
  modules: Module[];
  /** The days you study. Sunday is 0. */
  week: { name: 'Learn' | 'Practice' | 'Build' | 'Review'; day: number; when: string; hours: number; what: Text }[];
  /** The big project, one version at a time. */
  versions: { name: string; month: string; adds: Text; proves: string }[];
  stops: { name: string; when: string }[];
  pages: Page[];
  words: { name: string; text: Text }[];
};

const files = import.meta.glob<Book>(['../playbook.json', '../sample.json'], { eager: true, import: 'default' });
export const book = files['../playbook.json'] ?? files['../sample.json']!;
export const moduleOf = (id: string) => book.modules.find((m) => m.id === id);
export const pageOf = (id: string) => book.pages.find((p) => p.id === id);

/** The words alone. */
export const plain = (text: Text): string => (typeof text === 'string' ? text : text.map((bit) => (typeof bit === 'string' ? bit : plain(bit[1]))).join(''));

/** The same words, starting with a capital. */
export const upper = (text: Text): Text => {
  if (typeof text === 'string') return text.charAt(0).toUpperCase() + text.slice(1);
  const [first, ...rest] = text;
  return typeof first === 'string' ? [upper(first) as string, ...rest] : text;
};

/** One small thing to do. `key` is how it's remembered, so keep the order of what's in the file. */
export type Step = { key: string; deep: boolean } & (
  | { kind: 'idea'; name: string; text: Text }
  | { kind: 'question'; ask: Text; answer: Text }
  | { kind: 'code'; sample: Sample }
  | { kind: 'exercise'; text: Text; version?: string }
);
const made = new Map<Module, Step[]>();
export function stepsOf(m: Module) {
  const from = (part: Part, deep: boolean): Step[] => {
    const key = (kind: string, i: number) => `${deep ? 'd' : ''}${kind}${i + 1}`;
    return [
      ...part.ideas.map((x, i): Step => ({ key: key('i', i), deep, kind: 'idea', ...x })),
      ...part.questions.map((x, i): Step => ({ key: key('q', i), deep, kind: 'question', ...x })),
      ...(part.code ?? []).map((sample, i): Step => ({ key: key('c', i), deep, kind: 'code', sample })),
      ...part.exercises.map((x): Step => ({ key: x.id.replace(`${m.id}-`, ''), deep, kind: 'exercise', text: x.text, version: x.version })),
    ];
  };
  if (!made.has(m)) made.set(m, [...from(m, false), ...(m.deeper ? from(m.deeper, true) : [])]);
  return made.get(m)!;
}
/** Ideas and questions, which are fine on a phone. Code and exercises need a keyboard. */
export const isReading = (s: Step) => s.kind === 'idea' || s.kind === 'question';
export const nameOf = (s: Step): Text => (s.kind === 'idea' ? s.name : s.kind === 'question' ? s.ask : s.kind === 'code' ? fileOf(s.sample) : s.text);
/** A file keeps its name. Anything else gets a capital. */
export const fileOf = (sample: { file: string }) => (/^[^\s]*[./_]/.test(sample.file) ? sample.file : (upper(sample.file) as string));

/* ---------- Looking something up ---------- */
export type Found = { kind: 'word' | 'idea' | 'question' | 'code' | 'exercise' | 'page'; name: string; text: string; where: string; module?: Module; key?: string; page?: string };
let all: Found[] | null = null;
function everything() {
  const piece = (p: Piece): string => {
    if (p[0] === 'ul' || p[0] === 'ol') return p[1].map(plain).join(' ');
    if (p[0] === 'table') return p[2].flat().map(plain).join(' ');
    if (p[0] === 'checks') return p[1].map((c) => plain(c.text)).join(' ');
    if (p[0] === 'links') return p[1].map((l) => `${l.name} ${l.note}`).join(' ');
    return p[0] === 'code' ? p[1].text : plain(p[1]);
  };
  return (all ??= [
    ...book.words.map((w): Found => ({ kind: 'word', name: w.name, text: plain(w.text), where: 'Word' })),
    ...book.modules.flatMap((module) =>
      stepsOf(module).map((s): Found => {
        const text = s.kind === 'idea' ? plain(s.text) : s.kind === 'question' ? plain(s.answer) : s.kind === 'code' ? s.sample.text : '';
        return { kind: s.kind, name: plain(nameOf(s)), text, where: `${{ idea: 'Idea', question: 'Question', code: 'Code', exercise: 'Exercise' }[s.kind]} in ${module.name}`, module, key: s.key };
      }),
    ),
    ...book.pages.map((p): Found => ({ kind: 'page', name: p.name, text: p.text.map(piece).join(' '), where: 'The plan', page: p.id })),
  ]);
}
/** Everything with all of these words in it. Names count more than text, and whole beginnings more than middles. */
export function find(query: string): Found[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const score = (f: Found) => {
    const [name, text] = [f.name.toLowerCase(), f.text.toLowerCase()];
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
