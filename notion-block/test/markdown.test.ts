import { describe, expect, it } from 'vitest';
import { bits, changed, parse, plain, plainly, ticked, toChange, toMarkdown, type Block } from '../blocks/brain/src/markdown';

const words = (text: string) => plain(bits(text));
/** A note in short: each kind with its words, and what's inside it. */
const outline = (all: Block[]): unknown[] => all.map((b) => [b.kind, b.rows ?? (['code', 'math'].includes(b.kind) ? b.text : words(b.text)), ...(b.kids.length ? [outline(b.kids)] : [])]);
const change = (source: string, text: string) => {
  const [block] = parse(source);
  const { simple } = toChange(block!);
  return changed(block!, text, simple);
};

describe('words', () => {
  it('reads bold, links, code and the rest', () => {
    expect(bits('a **b *c*** ~~d~~ `e*f*` [g](https://x.y/z)')).toEqual([
      { is: 'text', text: 'a ' },
      { is: 'b', bits: [{ is: 'text', text: 'b ' }, { is: 'i', bits: [{ is: 'text', text: 'c' }] }] },
      { is: 'text', text: ' ' },
      { is: 's', bits: [{ is: 'text', text: 'd' }] },
      { is: 'text', text: ' ' },
      { is: 'code', text: 'e*f*' },
      { is: 'text', text: ' ' },
      { is: 'link', url: 'https://x.y/z', bits: [{ is: 'text', text: 'g' }] },
    ]);
    expect(bits('***both***')).toEqual([{ is: 'b', bits: [{ is: 'i', bits: [{ is: 'text', text: 'both' }] }] }]);
    expect(bits('<b>x </b><u>y</u>')).toEqual([{ is: 'b', bits: [{ is: 'text', text: 'x ' }] }, { is: 'u', bits: [{ is: 'text', text: 'y' }] }]);
  });
  it('leaves signs alone when they are only signs', () => {
    for (const text of ['2 * 3 * 4', 'snake_case_name', 'a ** b', '5 < 6 and 7 > 2', '$5 and $6', '[not a link]', 'half **bold', 'a `tick', 'R&D; now', '<script>alert(1)']) expect(words(text)).toBe(text);
    expect(words('\\*not bold\\* \\<b> &lt;i&gt; \\\\')).toBe('*not bold* <b> <i> \\');
  });
  it('keeps the words of colours, mentions and dates', () => {
    expect(words('<span color="red">hot <u>x</u></span> by <mention url="user://1">Sam</mention> on <date start="2027-03-10" start-time="09:00" />')).toBe('hot x by Sam on 2027-03-10 09:00');
    expect(bits('<mention url="https://n.so/abc" />')).toEqual([{ is: 'link', url: 'https://n.so/abc', bits: [] }]);
    expect(words('a\\\nb<br />c\nd')).toBe('a\nb\nc d');
    expect(bits('$x^2$')).toEqual([{ is: 'math', text: 'x^2' }]);
  });
});

describe('a note', () => {
  it('reads headings, lists inside lists, and to-dos', () => {
    const note = '# One\n\nText on\ntwo lines\n\n- a\n\t- b\n\t\t- [x] c\n- d\n1. e\n\n   inside e\n2. f\n\n> said\n> twice\n\n---';
    expect(outline(parse(note))).toEqual([
      ['h1', 'One'],
      ['text', 'Text on two lines'],
      ['list', 'a', [['list', 'b', [['todo', 'c']]]]],
      ['list', 'd'],
      ['number', 'e', [['text', 'inside e']]],
      ['number', 'f'],
      ['quote', 'said\ntwice'],
      ['rule', ''],
    ]);
  });
  it('reads code, tables and equations as they are', () => {
    const note = '```sql\nselect *\n  from a -- <b>\n```\n\n| a | b |\n| --- | :-: |\n| 1 \\| 2 | **x** |\n\n$$\nx < y\n$$\n\n````\n```\n````';
    expect(outline(parse(note))).toEqual([
      ['code', 'select *\n  from a -- <b>'],
      ['table', [['a', 'b'], ['1 | 2', '**x**']]],
      ['math', 'x < y'],
      ['code', '```'],
    ]);
  });
  it('reads toggles, callouts, columns and tables made of tags', () => {
    const note = [
      '<callout icon="💡" color="yellow_bg">',
      'Remember this',
      '',
      '<callout icon="🧠">',
      'Inside',
      '</callout>',
      '</callout>',
      '<toggle heading="h2">',
      'Title **bold**',
      '',
      '- kid',
      '</toggle>',
      '<columns><column ratio="50">',
      'left',
      '</column><column ratio="50">',
      'right',
      '</column></columns>',
      '<p />',
      '<ul>',
      '<li color="red">',
      'red item',
      '</li>',
      '</ul>',
      '<table header-row="true">',
      '<tr><th>a</th><td>b<br />c</td></tr>',
      '<tr>',
      '<td/>',
      '<td>d</td>',
      '</tr>',
      '</table>',
      '<page url="https://n.so/x">A page</page>',
      '<database url="https://n.so/y" inline="true">A list</database>',
      '<table-of-contents />',
      'after',
    ].join('\n');
    expect(outline(parse(note))).toEqual([
      ['callout', '', [['text', 'Remember this'], ['callout', '', [['text', 'Inside']]]]],
      ['toggle', 'Title bold', [['list', 'kid']]],
      ['group', '', [['group', '', [['text', 'left']]], ['group', '', [['text', 'right']]]]],
      ['group', '', [['list', 'red item']]],
      ['table', [['a', 'b<br />c'], ['', 'd']]],
      ['other', 'A page'],
      ['other', 'A list'],
      ['text', 'after'],
    ]);
  });
  it('never hangs or drops words on something broken', () => {
    for (const note of ['<callout icon="x">\nnever closed', '```\nnever closed', '<toggle>', '| a |', '- ', '>', '#', '</callout>', '<', '\\', '$$', '![a](', '<li>\n<li>\n</li>', '\t\t- deep', '**', '- [ ]']) parse(note);
    expect(outline(parse('<callout icon="x">\nnever closed'))).toEqual([['text', '<callout icon="x"> never closed']]);
    expect(outline(parse('| a | b'))).toEqual([['text', '| a | b']]);
  });
  it('can change exactly the lines that stand in the note by themselves', () => {
    const note = 'Plain\\\nmore\n\n## Head\n\n- [ ] do\n\t- inner **bold**\n\n<callout icon="x">\nIn a callout\n</callout>\n\nWith <mention url="user://1">Sam</mention>\n\n> quote';
    const raw: string[] = [];
    const walk = (all: Block[]) => all.forEach((b) => (b.raw && raw.push(b.raw), walk(b.kids)));
    walk(parse(note));
    expect(raw).toEqual(['Plain\\\nmore', '## Head', '- [ ] do', '- inner **bold**', 'In a callout', '> quote']);
    for (const r of raw) expect(note).toContain(r);
  });
});

describe('changing a line', () => {
  it('keeps the sign in front, and what you typed stays as typed', () => {
    expect(change('## Head', 'New <b> * head')).toBe('## New \\<b> \\* head');
    expect(change('- a', 'b\n\nc')).toBe('- b\\\nc');
    expect(change('2. a', 'snake_case costs $5')).toBe('2. snake_case costs \\$5');
  });
  it('shows plain words, unless there is something bold in them', () => {
    const [simple, bold] = parse('a \\* b\\\nc \\<d>\n\na **b** c');
    expect(toChange(simple!)).toEqual({ simple: true, text: 'a * b\nc <d>' });
    expect(toChange(bold!)).toEqual({ simple: false, text: 'a **b** c' });
    expect(changed(bold!, 'a **b** c and d <i>', false)).toBe('a **b** c and d \\<i>');
  });
  it('gives the same line back when nothing changed', () => {
    for (const source of ['a \\* b', '- [x] done', '> q', 'x\\\ny', 'a **b** \\<c>', 'see https://a.b/c_d_e*f now', '\\[x\\] \\`y\\`']) {
      const [block] = parse(source);
      const { simple, text } = toChange(block!);
      expect(changed(block!, text, simple)).toBe(source);
    }
  });
  it('ticks a to-do and back', () => {
    expect(ticked(parse('- [ ] a [ ]')[0]!)).toBe('- [x] a [ ]');
    expect(ticked(parse('- [x] a')[0]!)).toBe('- [ ] a');
  });
});

describe('a new note', () => {
  it('becomes what Notion expects, and reads back the same', () => {
    const lines = [{ kind: 'head', text: 'Joins' }, { kind: 'text', text: 'Left *first*' }, { kind: 'text', text: ' ' }, { kind: 'list', text: 'a_b' }, { kind: 'list', text: '<c>' }, { kind: 'todo', text: 'try it' }, { kind: 'todo', text: 'read', done: true }, { kind: 'text', text: 'End' }] as const;
    const note = toMarkdown([...lines]);
    expect(note).toBe('## Joins\n\nLeft \\*first\\*\n\n- a_b\n- \\<c>\n- [ ] try it\n- [x] read\n\nEnd');
    expect(outline(parse(note))).toEqual([['h2', 'Joins'], ['text', 'Left *first*'], ['list', 'a_b'], ['list', '<c>'], ['todo', 'try it'], ['todo', 'read'], ['text', 'End']]);
  });
  it('survives anything you type', () => {
    for (const text of ['**', '<mention url="x">', '$x$ and $y$', '&lt;', '~~no~~', '_a_ b_', '\\', 'a\\', '`', '[a](b)', '!', '2*3*4', '# not', ':smile:', '<br>'])
      expect(words(plainly(text))).toBe(text);
  });
});
