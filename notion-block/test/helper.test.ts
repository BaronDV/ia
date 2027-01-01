import { beforeEach, describe, expect, it, vi } from 'vitest';
import { change, help, readRow, whole } from '../src/brain';
import { pieces } from '../src/pieces';
import { PROMPTS, Sorry, idIn, readAnswer, readCards, readMarks, readPoints } from '../src/prompts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [HELPER, NOTES, AGENT, ROW, NOTE] = [id(1), id(2), id(3), id(10), id(20)];
const places = { helper: HELPER, notes: NOTES, agent: AGENT };
const no = async () => {};
const rich = (value: string) => ({ type: 'rich_text', rich_text: value ? pieces(value).map((plain_text) => ({ plain_text })) : [] });

/** A stand-in for Notion, with pages that remember what was saved. */
let pages: Record<string, any>;
let bodies: Record<string, string>;
let extra: { truncated?: boolean; unknown_block_ids?: string[] };
let session: { status: string[]; reply: string; credits: number | null };
const said: string[] = [];
const notion = {
  pages: {
    retrieve: vi.fn(async ({ page_id }: any) => {
      if (!pages[page_id]) throw Object.assign(new Error('no'), { code: 'object_not_found' });
      return structuredClone(pages[page_id]);
    }),
    update: vi.fn(async ({ page_id, properties }: any) => {
      for (const [name, value] of Object.entries<any>(properties))
        pages[page_id].properties[name] = value.type === 'rich_text' ? rich(value.rich_text.map((t: any) => t.text.content).join('')) : value;
    }),
    retrieveMarkdown: vi.fn(async ({ page_id }: any) => {
      if (!(page_id in bodies)) throw Object.assign(new Error('no'), { code: 'object_not_found' });
      return { markdown: bodies[page_id], truncated: false, unknown_block_ids: [], ...extra };
    }),
    updateMarkdown: vi.fn(async ({ page_id, type, insert_content: insert, update_content: update }: any) => {
      const now = bodies[page_id]!;
      if (type === 'insert_content') bodies[page_id] = (insert.position.type === 'start' ? [insert.content, now] : [now, insert.content]).filter(Boolean).join('\n\n');
      else for (const { old_str, new_str } of update.content_updates) bodies[page_id] = now.replace(old_str, () => new_str);
      return { markdown: bodies[page_id], truncated: false, unknown_block_ids: [] };
    }),
  },
  dataSources: { query: vi.fn(async () => ({ results: [] as any[] })) },
  sessions: {
    update: vi.fn(async ({ message }: any) => (said.push(message), { id: id(30) })),
    retrieve: vi.fn(async () => ({ status: session.status.length > 1 ? session.status.shift() : session.status[0], credits_used: session.credits, error: undefined as any })),
    queryEvents: vi.fn(async () => ({ results: [{ type: 'agent.message', content: [{ type: 'text', text: session.reply }] }] })),
    cancel: vi.fn(async () => ({})),
  },
} as any;

function ask(job: string, input: unknown = {}, more: { note?: string; status?: string; session?: string; list?: string } = {}) {
  pages[ROW] = {
    parent: { type: 'data_source_id', data_source_id: more.list ?? HELPER },
    in_trash: false,
    properties: {
      Job: { type: 'title', title: [{ plain_text: job }] },
      Note: rich(more.note ?? NOTE),
      Input: rich(JSON.stringify(input)),
      Status: { type: 'select', select: { name: more.status ?? 'Waiting' } },
      Result: rich(''),
      Session: rich(more.session ?? ''),
    },
  };
  return help(notion, ROW, places, no);
}
const cell = (name: string) => {
  const p = pages[ROW].properties[name];
  return p?.type === 'select' ? p.select.name : p?.type === 'number' ? p.number : p?.rich_text.map((t: any) => t.plain_text).join('');
};
const result = () => JSON.parse(cell('Result'));
const sorry = () => [cell('Status'), cell('Result') && result().sorry];

beforeEach(() => {
  pages = {
    [NOTE]: { parent: { type: 'data_source_id', data_source_id: NOTES }, in_trash: false, properties: { Name: { type: 'title', title: [{ plain_text: 'How joins work' }] }, 'In my words': rich('It starts from the left.') } },
  };
  bodies = { [NOTE]: '## Joins\n\nA join matches rows from two tables.\n\n- left\n- left outer' };
  extra = {};
  session = { status: ['in_progress', 'completed'], reply: '', credits: 4 };
  said.length = 0;
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('who may ask', () => {
  it('takes only the ID of a row', () => {
    expect(readRow({ row: ROW })).toBe(ROW);
    for (const body of [null, {}, { row: 1 }, { row: 'x' }, { row: `${ROW}/../` }, { page: ROW }]) expect(readRow(body)).toBeNull();
  });
  it('ignores a row from another list', async () => {
    await ask('open', {}, { list: id(99) });
    expect(notion.pages.retrieveMarkdown).not.toHaveBeenCalled();
    expect(notion.pages.update).not.toHaveBeenCalled();
  });
  it('ignores everything until it knows which list is its own', async () => {
    await ask('open');
    notion.pages.update.mockClear();
    pages[ROW].properties.Status.select.name = 'Waiting';
    await help(notion, ROW, {}, no);
    expect(notion.pages.update).not.toHaveBeenCalled();
  });
  it('opens notes, and no other page', async () => {
    pages[id(21)] = { parent: { type: 'data_source_id', data_source_id: id(98) }, in_trash: false, properties: {} };
    bodies[id(21)] = 'A diary';
    await ask('open', {}, { note: id(21) });
    expect(sorry()).toEqual(['Failed', 'closed']);
    expect(cell('Result')).not.toContain('diary');
    await ask('add', { text: 'hi' }, { note: id(21) });
    expect(sorry()).toEqual(['Failed', 'closed']);
    expect(bodies[id(21)]).toBe('A diary');
    await ask('open', {}, { note: 'not an id' });
    expect(sorry()).toEqual(['Failed', 'closed']);
  });
  it('does a row once, and leaves one the app gave up on', async () => {
    for (const status of ['Done', 'Failed']) await ask('add', { text: 'again' }, { status });
    expect(notion.pages.updateMarkdown).not.toHaveBeenCalled();
  });
});

describe('opening', () => {
  it('gives the text, and says when some of it is missing', async () => {
    await ask('open');
    expect(cell('Status')).toBe('Done');
    expect(result()).toEqual({ text: bodies[NOTE], missing: false });
    extra = { unknown_block_ids: [id(5)] };
    await ask('open');
    expect(result().missing).toBe(true);
    extra = { truncated: true };
    await ask('open');
    expect(result().missing).toBe(true);
  });
  it('fits a very long note into the row, and never cuts an emoji in two', async () => {
    bodies[NOTE] = '🧠"\n'.repeat(70_000);
    await ask('open');
    const sent = notion.pages.update.mock.calls.at(-1)[0].properties.Result.rich_text.map((t: any) => t.text.content);
    expect(sent.length).toBeLessThanOrEqual(100);
    expect(sent.every((t: string) => t.length <= 2000 && !/^[\uDC00-\uDFFF]/.test(t))).toBe(true);
    expect(result().missing).toBe(true);
    expect(bodies[NOTE]!.startsWith(result().text)).toBe(true);
    expect(pieces(`${'a'.repeat(1999)}🧠`)).toEqual(['a'.repeat(1999), '🧠']);
  });
  it('waits for a note that was made a moment ago', async () => {
    const late = pages[NOTE];
    delete pages[NOTE];
    let tries = 0;
    pages[ROW] = undefined;
    const wait = async () => void (++tries === 2 && (pages[NOTE] = late));
    await ask('open').catch(() => {});
    pages[ROW].properties.Status = { type: 'select', select: { name: 'Waiting' } };
    delete pages[NOTE];
    await help(notion, ROW, places, wait);
    expect(cell('Status')).toBe('Done');
  });
});

describe('writing', () => {
  it('adds to the end, or above everything', async () => {
    await ask('add', { text: 'The end' });
    await ask('add', { text: '## Summary', top: true });
    expect(bodies[NOTE]!.startsWith('## Summary\n\n## Joins')).toBe(true);
    expect(bodies[NOTE]!.endsWith('- left outer\n\nThe end')).toBe(true);
    expect(result().text).toBe(bodies[NOTE]);
  });
  it('adds once when it is run again, even if Notion spaced it differently', async () => {
    bodies[NOTE] += '\n\n- one\n- two';
    await ask('add', { text: '- one\n\n- two' }, { status: 'Working' });
    await ask('add', { text: '- one\n\n- two', again: true });
    expect(notion.pages.updateMarkdown).not.toHaveBeenCalled();
    expect(cell('Status')).toBe('Done');
    // The first time, the same words may be meant.
    await ask('add', { text: '- two' });
    expect(bodies[NOTE]!.endsWith('- two\n\n- two')).toBe(true);
  });
  it('changes one paragraph, and nothing else', async () => {
    await ask('edit', { old: 'A join matches rows from two tables.', now: 'A join pairs rows.' });
    expect(bodies[NOTE]).toBe('## Joins\n\nA join pairs rows.\n\n- left\n- left outer');
    const sent = notion.pages.updateMarkdown.mock.calls[0][0];
    expect(sent).toMatchObject({ type: 'update_content', markdown_version: 'v2' });
    expect(JSON.stringify(sent)).not.toContain('allow_deleting_content');
  });
  it('tells a line from the same words inside another one', async () => {
    await ask('edit', { old: '- left', now: '- left join' });
    expect(bodies[NOTE]).toContain('- left join\n- left outer');
    expect(change('- left outer\n- left', '- left', '- x')).toEqual({ old_str: '- left outer\n- left', new_str: '- left outer\n- x' });
    expect(change('\nab\n\ta', 'a', 'b').new_str.endsWith('\tb')).toBe(true);
    expect(whole('a\n\n\ta\nab\nba', 'a')).toEqual([0, 4]);
  });
  it('saves nothing when the paragraph changed or stands there twice', async () => {
    const before = bodies[NOTE];
    await ask('edit', { old: 'Not there', now: 'x' });
    expect(sorry()).toEqual(['Failed', 'changed']);
    await ask('edit', { old: 'A join', now: 'x' }); // only part of a line
    expect(sorry()).toEqual(['Failed', 'changed']);
    expect(bodies[NOTE]).toBe(before);
    bodies[NOTE] += '\n- left';
    await ask('edit', { old: '- left', now: 'x' });
    expect(sorry()).toEqual(['Failed', 'twice']);
    expect(notion.pages.updateMarkdown).not.toHaveBeenCalled();
  });
  it('knows a change it already made', async () => {
    await ask('edit', { old: 'Gone now', now: '- left outer' }, { status: 'Working' });
    expect(cell('Status')).toBe('Done');
    expect(notion.pages.updateMarkdown).not.toHaveBeenCalled();
  });
  it('never saves an empty paragraph or a broken request', async () => {
    for (const input of [{ old: '- left', now: ' ' }, { old: 5, now: 'x' }, {}]) {
      await ask('edit', input);
      expect(sorry()).toEqual(['Failed', 'failed']);
    }
    await ask('add', { text: '' });
    await ask('delete', {});
    expect(sorry()).toEqual(['Failed', 'failed']);
    expect(notion.pages.updateMarkdown).not.toHaveBeenCalled();
  });
  it('leaves a busy moment to the next try', async () => {
    notion.pages.updateMarkdown.mockRejectedValueOnce(Object.assign(new Error('busy'), { code: 'rate_limited' }));
    await expect(ask('add', { text: 'x' })).rejects.toThrow('busy');
    expect(cell('Status')).toBe('Working');
    notion.pages.updateMarkdown.mockRejectedValueOnce(Object.assign(new Error('bad'), { code: 'validation_error' }));
    await ask('add', { text: 'x' });
    expect(sorry()).toEqual(['Failed', 'refused']);
  });
});

describe('asking the AI', () => {
  it('answers from the notes, and keeps the credits', async () => {
    session.reply = `Here you go:\n\`\`\`json\n{"answer":"Left first.","notes":["https://app.notion.com/p/Joins-${NOTE.replaceAll('-', '')}","${NOTE}","nonsense"]}\n\`\`\``;
    await ask('ask', { question: 'How do joins work?' });
    expect(result()).toEqual({ answer: 'Left first.', notes: [NOTE] });
    expect(cell('Credits')).toBe(4);
    expect(cell('Session')).toBe(id(30));
    expect(notion.sessions.update).toHaveBeenCalledWith({ agent_id: AGENT, message: PROMPTS.ask('How do joins work?') });
  });
  it('picks up a slow answer without asking twice', async () => {
    session.status = ['in_progress'];
    await ask('ask', { question: 'How?' });
    expect(cell('Status')).toBe('Working');
    expect(cell('Result')).toBe('');
    session = { status: ['completed'], reply: '{"answer":"Done"}', credits: 7 };
    await help(notion, ROW, places, no);
    expect(result()).toEqual({ answer: 'Done', notes: [] });
    expect(notion.sessions.update).toHaveBeenCalledTimes(1);
  });
  it('puts the note in the question, and only notes', async () => {
    session.reply = '{"questions":[{"question":"What is a join?","answer":"Matching rows."},{"question":"","answer":"x"},"bad"]}';
    await ask('quiz', { notes: [NOTE] });
    expect(result()).toEqual([{ question: 'What is a join?', answer: 'Matching rows.' }]);
    expect(said[0]).toContain('<note title="How joins work">\nIn my own words: It starts from the left.\n\n## Joins');
    pages[id(21)] = { parent: { type: 'data_source_id', data_source_id: id(98) }, in_trash: false, properties: {} };
    bodies[id(21)] = 'A diary that is long enough to make five questions about.';
    await ask('quiz', { notes: [NOTE, id(21)] });
    expect(sorry()).toEqual(['Failed', 'closed']);
    expect(said).toHaveLength(1);
  });
  it('does not pay for an empty note', async () => {
    bodies[NOTE] = '';
    pages[NOTE].properties['In my words'] = rich('');
    await ask('cards');
    expect(sorry()).toEqual(['Failed', 'empty']);
    expect(notion.sessions.update).not.toHaveBeenCalled();
  });
  it('marks what was answered, including what was left empty', async () => {
    session.reply = '{"marks":[{"mark":"right","said":"Yes."},{"mark":"no","said":"It was empty."}]}';
    await ask('mark', { given: [{ question: 'a', answer: 'b', given: 'b' }, { question: 'c', answer: 'd', given: '' }] }, { note: '' });
    expect(result().map((m: any) => m.mark)).toEqual(['right', 'no']);
    expect(said[0]).toContain('(left empty)');
  });
  it('says why there is no answer, and still counts what it cost', async () => {
    session.reply = 'I could not find anything.';
    await ask('ask', { question: 'How?' });
    expect(sorry()).toEqual(['Failed', 'unclear']);
    expect(cell('Credits')).toBe(4);
    await help(notion, ROW, places, no);
    session.status = ['failed'];
    await ask('ask', { question: 'How?' });
    expect(sorry()).toEqual(['Failed', 'failed']);
    notion.sessions.retrieve.mockResolvedValueOnce({ status: 'failed', error: { code: 'credit_limit', message: '' } });
    await ask('ask', { question: 'How?' });
    expect(sorry()).toEqual(['Failed', 'paused']);
    notion.sessions.update.mockRejectedValueOnce(Object.assign(new Error('no'), { code: 'object_not_found' }));
    await ask('ask', { question: 'How?' });
    expect(sorry()).toEqual(['Failed', 'off']);
    await ask('ask', { question: ' ' });
    expect(sorry()).toEqual(['Failed', 'failed']);
  });
  it('never approves anything the agent wants to do', async () => {
    session.status = ['requires_action'];
    await ask('tidy');
    expect(notion.sessions.cancel).toHaveBeenCalledTimes(1);
    expect(sorry()).toEqual(['Failed', 'failed']);
  });
  it('is off without an agent', async () => {
    pages[ROW] = undefined;
    await ask('open');
    pages[ROW].properties.Job.title[0].plain_text = 'tidy';
    pages[ROW].properties.Status = { type: 'select', select: { name: 'Waiting' } };
    await help(notion, ROW, { helper: HELPER, notes: NOTES }, no);
    expect(sorry()).toEqual(['Failed', 'off']);
  });
});

describe('what the AI says', () => {
  const fails = (run: () => unknown) => expect(run).toThrow(Sorry);
  it('must have the right shape', () => {
    fails(() => readAnswer('{"answer": 5}'));
    fails(() => readAnswer('{"answer": "half'));
    fails(() => readAnswer('["answer"]'));
    fails(() => readCards('{"cards":[]}'));
    expect(readCards('{"questions":[]}')).toEqual([]);
    expect(readCards(JSON.stringify({ questions: Array(9).fill({ question: 'q', answer: 'a' }) }))).toHaveLength(5);
    expect(readCards('{"questions":[{"question":"q"},null,{"question":["q"],"answer":"a"}]}')).toEqual([]);
    fails(() => readPoints('{"points":["",3]}'));
    expect(readPoints('{"points":["one\\ntwo"]}')).toEqual(['one two']);
    fails(() => readMarks('{"marks":[{"mark":"right","said":""}]}', 2));
    fails(() => readMarks('{"marks":[{"mark":"perfect","said":""}]}', 1));
  });
  it('keeps the ID out of any kind of link', () => {
    const bare = NOTE.replaceAll('-', '');
    expect(idIn(`https://www.notion.so/team/How-joins-work-${bare}?pvs=4`)).toBe(NOTE);
    expect(idIn(NOTE.toUpperCase())).toBe(NOTE);
    expect(idIn(`${bare}0`)).toBe('');
    expect(idIn(7)).toBe('');
  });
});

describe('tidying up', () => {
  it('empties rows the app never came back for, and never fails because of it', async () => {
    pages[id(11)] = { properties: { Input: rich('a question'), Result: rich('an answer') } };
    notion.dataSources.query.mockResolvedValueOnce({ results: [{ id: id(11) }] });
    await ask('open');
    expect(pages[id(11)].properties.Result).toEqual(rich(''));
    expect(pages[id(11)].properties.Input).toEqual(rich(''));
    notion.dataSources.query.mockRejectedValueOnce(new Error('busy'));
    await ask('open');
    expect(cell('Status')).toBe('Done');
  });
});
