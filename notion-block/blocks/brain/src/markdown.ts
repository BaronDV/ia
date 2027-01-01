/** Notion's Markdown, taken apart so a note can be read and one paragraph of it changed. No screens here. */

export type Bit =
  | { is: 'text' | 'code' | 'math'; text: string }
  | { is: 'break' }
  | { is: 'b' | 'i' | 's' | 'u'; bits: Bit[] }
  /** `url` is where it goes. Without `bits` the page's own name belongs there. */
  | { is: 'link'; url: string; bits: Bit[] };
export type Kind = 'text' | 'h1' | 'h2' | 'h3' | 'h4' | 'list' | 'number' | 'todo' | 'quote' | 'callout' | 'toggle' | 'code' | 'math' | 'table' | 'rule' | 'image' | 'group' | 'other';
export type Block = {
  kind: Kind;
  /** As written in the note, without the sign in front of it. */
  text: string;
  /** The whole line as it stands in the note, when it can be changed here. */
  raw?: string;
  /** What stands in front of the text, like "- " or "## ". */
  sign: string;
  done?: boolean;
  /** The emoji of a callout, the number of a list item, the address of a picture, or what this is. */
  extra?: string;
  rows?: string[][];
  kids: Block[];
};

/* ---------- Words ---------- */
const ENTITY: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: '\u00a0' };
const TAG = /^<([a-z][a-z-]*)((?:\s+[a-z-]+(?:="[^"]*")?)*)\s*(\/?)>/;
const attribute = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]?.replace(/&(\w+);/g, (all, key) => ENTITY[key] ?? all) ?? '';

/** Where this sign comes next, skipping code and anything with a backslash before it. */
function next(text: string, sign: string, from: number) {
  for (let i = from; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text.startsWith(sign, i)) return i;
    else if (text[i] === '`') {
      const run = text.slice(i).match(/^`+/)![0];
      const end = text.indexOf(run, i + run.length);
      if (end > 0) i = end + run.length - 1;
    }
  }
  return -1;
}
/** Where a tag closes, counting the same tag inside it. Gives the start of the closing one. */
function closing(text: string, name: string, from: number) {
  const tags = new RegExp(`<(/?)${name}(?=[\\s/>])[^>]*?(/?)>`, 'g');
  tags.lastIndex = from;
  for (let depth = 1, found; (found = tags.exec(text)); ) {
    if (found[1]) depth--;
    else if (!found[2]) depth++;
    if (!depth) return found.index;
  }
  return -1;
}
const MARKS = [['**', 'b'], ['__', 'b'], ['~~', 's'], ['*', 'i'], ['_', 'i']] as const;
const letter = (c?: string) => !!c && /[\p{L}\p{N}]/u.test(c);

export function bits(text: string): Bit[] {
  const all: Bit[] = [];
  const say = (more: string) => {
    const last = all.at(-1);
    if (last?.is === 'text') last.text += more;
    else if (more) all.push({ is: 'text', text: more });
  };
  for (let i = 0; i < text.length; ) {
    const rest = text.slice(i);
    const found = ((): [Bit | string, number] | null => {
      if (/^\\\n/.test(rest)) return [{ is: 'break' }, 2];
      if (/^\\[!-/:-@[-`{-~]/.test(rest)) return [rest[1]!, 2];
      if (rest[0] === '\n') return [' ', 1];
      const entity = rest.match(/^&(\w+);/);
      if (entity && ENTITY[entity[1]!]) return [ENTITY[entity[1]!]!, entity[0].length];
      const ticks = rest.match(/^`+/)?.[0];
      if (ticks) {
        const end = text.indexOf(ticks, i + ticks.length);
        return end > 0 ? [{ is: 'code', text: text.slice(i + ticks.length, end).replace(/^ (.*) $/, '$1') }, end + ticks.length - i] : [ticks, ticks.length];
      }
      if (/^\$[^\s$]/.test(rest)) {
        const end = next(text, '$', i + 1);
        if (end > 0 && text[end - 1] !== ' ' && !/\d/.test(text[end + 1] ?? '')) return [{ is: 'math', text: text.slice(i + 1, end) }, end + 1 - i];
      }
      for (const [sign, is] of MARKS) {
        if (!rest.startsWith(sign) || /^\s|^$/.test(rest.slice(sign.length, sign.length + 1)) || (sign.includes('_') && letter(text[i - 1]))) continue;
        let end = next(text, sign, i + sign.length);
        // ***both***: the outer pair closes last.
        if (sign === '**' && text[end + 2] === '*') end++;
        if (sign === '*' && text[end + 1] === '*') end = next(text, sign, end + 2);
        if (end > i + sign.length && !/\s/.test(text[end - 1]!) && !(sign.includes('_') && letter(text[end + sign.length]))) return [{ is, bits: bits(text.slice(i + sign.length, end)) }, end + sign.length - i];
        return [sign, sign.length];
      }
      if (rest[0] === '[') {
        const source = rest.match(/^\[\^([^\]]+)\]/);
        if (source) return [{ is: 'link', url: source[1]!, bits: [{ is: 'text', text: 'source' }] }, source[0].length];
        const end = next(text, '](', i + 1);
        const close = end > 0 ? next(text, ')', end + 2) : -1;
        if (close > 0) return [{ is: 'link', url: text.slice(end + 2, close).replace(/^<|>$|\s.*$/g, ''), bits: bits(text.slice(i + 1, end)) }, close + 1 - i];
      }
      const tag = rest.match(TAG);
      if (!tag) return null;
      const [open, name, attributes, alone] = tag as unknown as [string, string, string, string];
      if (name === 'br') return [{ is: 'break' }, open.length];
      if (name === 'date') return [[attribute(attributes, 'start'), attribute(attributes, 'start-time'), attribute(attributes, 'end') && `to ${attribute(attributes, 'end')}`].filter(Boolean).join(' '), open.length];
      const end = alone ? -1 : closing(text, name, i + open.length);
      if (!alone && end < 0) return null;
      const inner = alone ? '' : text.slice(i + open.length, end);
      const length = alone ? open.length : end + name.length + 3 - i;
      if (name === 'b' || name === 'i' || name === 's' || name === 'u') return [{ is: name, bits: bits(inner) }, length];
      const url = attribute(attributes, 'url');
      // The words in a mention are already plain.
      if (url) return [{ is: 'link', url, bits: inner ? [{ is: 'text', text: inner }] : [] }, length];
      for (const bit of bits(inner)) if (bit.is === 'text') say(bit.text); else all.push(bit);
      return ['', length];
    })();
    if (!found) say(rest[0]!);
    else if (typeof found[0] === 'string') say(found[0]);
    else all.push(found[0]);
    i += found?.[1] ?? 1;
  }
  return all;
}
/** Only the words. */
export const plain = (all: Bit[]): string => all.map((b) => (b.is === 'break' ? '\n' : 'text' in b ? b.text : plain(b.bits))).join('');

/* ---------- Paragraphs ---------- */
const SPAN = new Set(['b', 'i', 's', 'u', 'span', 'mention', 'date', 'br', 'link-preview']);
const TITLED: Record<string, Kind> = { p: 'text', h1: 'h1', h2: 'h2', h3: 'h3', h4: 'h4', quote: 'quote', toggle: 'toggle', li: 'list', todo: 'todo' };
/** What can't be shown here, in words. */
const OTHER: Record<string, string> = { page: 'page', folder: 'folder', database: 'database', file: 'file', pdf: 'PDF', audio: 'sound', video: 'video', bookmark: 'link', embed: 'embed', external_object_instance: 'embed', 'custom-block': 'app', mail: 'email' };
const SIGNS: [RegExp, Kind][] = [
  [/^#{1,4} +/, 'h1'],
  [/^[-*+] \[[ xX]\] ?/, 'todo'],
  [/^[-*+] +/, 'list'],
  [/^\d{1,9}[.)] +/, 'number'],
  [/^> ?/, 'quote'],
];
const depth = (line: string) => [...line.match(/^\s*/)![0]].reduce((sum, c) => sum + (c === '\t' ? 4 : 1), 0);
/** Has a tag in it, like a mention or a colour. Those are changed in Notion, so none of it gets lost. */
const tagged = (text: string) => /(^|[^\\])(<\/?[a-z]|!\[)/i.test(text);
const cells = (line: string) => line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replaceAll('\\|', '|'));

export function parse(source: string): Block[] {
  const lines = source.split('\n');
  const all: Block[] = [];
  const begins = (line: string) => {
    const text = line.trimStart();
    const tag = text.match(TAG);
    return SIGNS.some(([sign]) => sign.test(text)) || /^(`{3,}|\$\$\s*$|([-*_]\s*){3,}$|!\[|\|)/.test(text) || (!!tag && !SPAN.has(tag[1]!));
  };
  for (let i = 0; i < lines.length; ) {
    const line = lines[i]!;
    const text = line.trim();
    if (!text) {
      i++;
      continue;
    }
    /* A tag around other blocks, or around something only Notion can show. */
    const tag = text.match(TAG);
    if (tag && !SPAN.has(tag[1]!)) {
      const [open, name, attributes, alone] = tag as unknown as [string, string, string, string];
      const here = lines.slice(i).join('\n').trimStart();
      const end = alone ? open.length : closing(here, name, open.length);
      if (end >= 0) {
        const inner = alone ? '' : here.slice(open.length, end);
        const whole = alone ? open : here.slice(0, end + name.length + 3);
        // Something may follow on the same line.
        const after = here.slice(whole.length).split('\n')[0]!;
        i += whole.split('\n').length;
        if (after.trim()) lines.splice(i, 0, after);
        all.push(...element(name, attributes, inner));
        continue;
      }
    }
    /* Code and equations, until the same sign closes them. */
    const fence = text.match(/^(`{3,}|\$\$)(.*)$/);
    if (fence && (fence[1] !== '$$' || !fence[2]!.trim())) {
      let end = i + 1;
      while (end < lines.length && lines[end]!.trim() !== fence[1]) end++;
      const lead = line.match(/^\s*/)![0];
      all.push({ kind: fence[1] === '$$' ? 'math' : 'code', text: lines.slice(i + 1, end).map((l) => (l.startsWith(lead) ? l.slice(lead.length) : l)).join('\n'), sign: '', kids: [] });
      i = end + 1;
      continue;
    }
    if (/^([-*_]\s*){3,}$/.test(text)) {
      all.push({ kind: 'rule', text: '', sign: '', kids: [] });
      i++;
      continue;
    }
    if (text[0] === '|' && /^\|?[\s:|-]+\|?$/.test(lines[i + 1]?.trim() ?? '')) {
      let end = i + 2;
      while (lines[end]?.trim().startsWith('|')) end++;
      all.push({ kind: 'table', text: '', sign: '', rows: [lines[i]!, ...lines.slice(i + 2, end)].map(cells), kids: [] });
      i = end;
      continue;
    }
    const image = text.match(/^!\[((?:[^\]\\]|\\.)*)\]\(<?([^)\s>]+)>?\)$/);
    if (image) {
      all.push({ kind: 'image', text: image[1]!, sign: '', extra: image[2], kids: [] });
      i++;
      continue;
    }
    /* A line of text, with the lines that belong to it. */
    const sign = SIGNS.map(([pattern, kind]) => [text.match(pattern)?.[0] ?? '', kind] as const).find(([found]) => found);
    let end = i + 1;
    while (end < lines.length && lines[end]!.trim() && (/(^|[^\\])(\\\\)*\\$/.test(lines[end - 1]!) || !begins(lines[end]!) || (sign?.[1] === 'quote' && lines[end]!.trimStart().startsWith('>')))) end++;
    const raw = lines.slice(i, end).join('\n').slice(line.length - line.trimStart().length);
    const at = depth(line);
    i = end;
    let kind: Kind = sign?.[1] ?? 'text';
    const words = raw.slice(sign?.[0].length ?? 0);
    if (kind === 'h1') kind = `h${sign![0].trim().length}` as Kind;
    const block: Block = { kind, text: kind === 'quote' ? words.replace(/\n\s*> ?/g, '\\\n') : words, sign: sign?.[0] ?? '', kids: [] };
    if (kind === 'todo') block.done = /\[x\]/i.test(block.sign);
    if (kind === 'number') block.extra = sign![0].trim();
    if (!tagged(words) && !(kind === 'quote' && raw.includes('\n'))) block.raw = raw;
    if (kind === 'list' || kind === 'number' || kind === 'todo') {
      let last = i;
      for (let j = i; j < lines.length && (!lines[j]!.trim() || depth(lines[j]!) > at); j++) if (lines[j]!.trim()) last = j + 1;
      block.kids = parse(lines.slice(i, last).join('\n'));
      i = last;
    }
    all.push(block);
  }
  return all;
}

function element(name: string, attributes: string, inner: string): Block[] {
  const block = (kind: Kind, more: Partial<Block> = {}): Block => ({ kind, text: '', sign: '', kids: [], ...more });
  const named = TITLED[name];
  if (named) {
    const [title = '', ...rest] = inner.replace(/^\n/, '').split(/\n\s*\n/);
    return title.trim() || rest.length ? [block(named, { text: title.trim(), kids: parse(rest.join('\n\n')), ...(named === 'todo' && { done: attribute(attributes, 'checked') === 'true' }) })] : [];
  }
  if (name === 'callout') return [block('callout', { extra: attribute(attributes, 'icon'), kids: parse(inner) })];
  if (name === 'equation') return [block('math', { text: inner.trim() })];
  if (name === 'image') return [block('image', { text: inner.trim(), extra: attribute(attributes, 'source') })];
  if (name === 'table') {
    const rows = [...inner.matchAll(/<tr[^>]*>([^]*?)<\/tr>/g)].map((r) => [...r[1]!.matchAll(/<t[dh][^>]*?(?:\/>|>([^]*?)<\/t[dh]>)/g)].map((c) => (c[1] ?? '').trim()));
    return rows.length ? [block('table', { rows })] : [];
  }
  if (name === 'table-of-contents') return [];
  if (OTHER[name]) return [block('other', { text: inner.split('\n')[0]!.trim(), extra: OTHER[name] })];
  // Columns, tabs, synced blocks and the rest: what's inside them is what matters.
  return inner.trim() ? [block('group', { kids: parse(inner) })] : [];
}

/* ---------- Writing ---------- */
/** What you typed, so that it comes back exactly like that. Addresses stay whole. */
export const plainly = (text: string) =>
  text
    .split(/(https?:\/\/[^\s<>]+)/)
    .map((part, i) => (i % 2 ? part : part.replace(/[\\`*[\]<$]|~(?=~)|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|&(?=\w+;)/gu, '\\$&')))
    .join('');

/** A paragraph as you'd change it. With bold words or links in it, their signs show too. */
export function toChange(block: Block) {
  const all = bits(block.text);
  const simple = all.every((b) => b.is === 'text' || b.is === 'break');
  return { simple, text: simple ? plain(all) : block.text.replaceAll('\\\n', '\n') };
}
/** The line to put in its place. A new line stays inside the same paragraph. */
export function changed(block: Block, text: string, simple: boolean) {
  const clean = text.trim().replace(/\n{2,}/g, '\n');
  return block.sign + (simple ? plainly(clean) : clean.replace(/(?<!\\)<(?=[a-z/])/gi, '\\<')).replaceAll('\n', '\\\n');
}
export const ticked = (block: Block) => block.raw!.replace(/\[[ xX]\]/, block.done ? '[ ]' : '[x]');

export type Line = { kind: 'text' | 'head' | 'list' | 'todo'; text: string; done?: boolean };
/** The lines of a new note, as Notion wants them. */
export function toMarkdown(lines: Line[]) {
  const sign = (l: Line) => ({ text: '', head: '## ', list: '- ', todo: l.done ? '- [x] ' : '- [ ] ' })[l.kind];
  const full = lines.filter((l) => l.text.trim());
  const item = (l?: Line) => l?.kind === 'list' || l?.kind === 'todo';
  return full.map((l, i) => (i ? (item(l) && item(full[i - 1]) ? '\n' : '\n\n') : '') + sign(l) + plainly(l.text.trim())).join('');
}
