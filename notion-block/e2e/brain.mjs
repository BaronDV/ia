/**
 * Stands in for Notion behind the Second Brain helper. The real helper code from src/brain.ts runs here, with made-up
 * notes and made-up AI answers, and writes its result into the same row of the test shell that the block reads.
 */
import { execFileSync } from 'node:child_process';

const here = new URL('..', import.meta.url).pathname;
execFileSync('npx', ['tsc', '-p', 'tsconfig.worker.json'], { cwd: here });
const { help, readRow } = await import('../dist/brain.js');

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const LECTURE = id(3005);
export const NOTES = {
  [LECTURE]: `<callout icon="💡" color="green_bg">
A join **matches rows** from two tables on a column they share.
</callout>

## Which rows stay

- **Inner join:** only rows with a match
- **Left join:** every row on the left
	- No match on the right means empty cells
- Full join: every row from both

| Join | Keeps | Use it for |
| --- | --- | --- |
| Inner | Matches only | Orders with a customer |
| Left | All of the left table | Customers without orders |

## Try it

\`\`\`sql
select c.name, o.total
from customers c
left join orders o on o.customer_id = c.id
\`\`\`

- [x] Write one inner join
- [ ] Turn it into a left join

<toggle>
Why is my left join slow?

Often the column on the right has no index, so every row is compared with the whole table.
</toggle>

See <mention url="https://app.example/${id(3006).replaceAll('-', '')}">Lecture 2</mention> before the next class.

- [ ] Ask about it in class`,
  [id(3006)]: '## Start from the inside\n\nThe plan is a tree. The innermost step runs first.',
};
const JSONS = {
  'Answer this question': { answer: 'You wrote down two things about joins:\n\n- A join **matches rows** on a column both tables share.\n- A left join keeps every row on the left, even without a match.', notes: [LECTURE, id(3007), 'https://app.example/not-a-note'] },
  'Write a quiz': { questions: [{ question: 'What does a join do?', answer: 'It matches rows from two tables on a column they share.' }, { question: 'Which rows does a left join keep?', answer: 'Every row on the left, and empty cells where there is no match.' }, { question: 'Why can a left join be slow?', answer: 'The column on the right has no index, so every row is compared with the whole table.' }] },
  'I answered a quiz': { marks: [{ mark: 'right', said: 'Yes, and you remembered the shared column.' }, { mark: 'almost', said: 'You have the left side. You missed what happens when there is no match: the cells are empty.' }, { mark: 'no', said: 'You left this one empty. It’s about the missing index.' }] },
  'Suggest review cards': { questions: [{ question: 'When do you use a left join instead of an inner join?', answer: 'When you also want the rows that have no match.' }, { question: 'Why does an index make a join faster?', answer: 'The database can look up each match instead of reading the whole table.' }] },
  'Write a short summary': { points: ['A join matches rows from two tables on a shared column.', 'A left join keeps every row on the left, even without a match.', 'A missing index is the usual reason a join is slow.'] },
};

/** Answers for the helper in this phone. Change `options` while it runs. */
export async function standIn(p, address, options = {}) {
  const bodies = { ...NOTES };
  const rows = {};
  const sessions = {};
  const calls = [];
  const frame = () => p.page.frames().find((f) => f.url().includes('//brain.'));
  // What the block asks for, as the test shell receives it.
  await p.page.exposeFunction('seen', (page) => (rows[page.id] = Object.fromEntries(page.properties.map((one) => [one.key, one]))));
  const listen = () => {
    window.answerRow = (pageId, propertiesByKey) => parent.postMessage({ type: 'updatePage', requestId: crypto.randomUUID(), target: { type: 'data_source_descendant', dataSourceKey: 'helper', pageId }, propertiesByKey }, '*');
    addEventListener('message', (e) => e.data?.type === 'createPageResult' && e.data.page?.parent.key === 'helper' && window.seen(e.data.page));
  };
  await p.context.addInitScript(listen);
  await frame().evaluate(listen);
  const words = (parts = []) => parts.map((t) => ({ plain_text: t.plain_text ?? t.text.content }));
  const NAMES = { job: 'Job', note: 'Note', input: 'Input', status: 'Status', result: 'Result', session: 'Session', credits: 'Credits' };
  const notion = {
    pages: {
      async retrieve({ page_id }) {
        if (!rows[page_id]) return { parent: { type: 'data_source_id', data_source_id: id(2) }, in_trash: false, properties: { Name: { type: 'title', title: [{ plain_text: 'How joins work' }] } } };
        const properties = Object.fromEntries(Object.entries(NAMES).map(([key, name]) => [name, rows[page_id][key]]));
        return { parent: { type: 'data_source_id', data_source_id: id(1) }, in_trash: false, properties };
      },
      async update({ page_id, properties }) {
        const sent = {};
        for (const [key, name] of Object.entries(NAMES)) {
          const value = properties[name];
          if (!value) continue;
          sent[key] = value.type === 'rich_text' ? { type: 'rich_text', rich_text: words(value.rich_text) } : value;
          rows[page_id][key] = sent[key];
        }
        await frame().evaluate(([row, values]) => window.answerRow(row, values), [page_id, sent]);
      },
      retrieveMarkdown: async ({ page_id }) => ({ markdown: bodies[page_id] ?? '', truncated: false, unknown_block_ids: options.missing ? [id(9)] : [] }),
      async updateMarkdown({ page_id, type, insert_content: insert, update_content: update }) {
        const now = bodies[page_id] ?? '';
        if (type === 'insert_content') bodies[page_id] = (insert.position.type === 'start' ? [insert.content, now] : [now, insert.content]).filter(Boolean).join('\n\n');
        else for (const { old_str, new_str } of update.content_updates) bodies[page_id] = now.replace(old_str, () => new_str);
        return { markdown: bodies[page_id], truncated: false, unknown_block_ids: [] };
      },
    },
    dataSources: { query: async () => ({ results: [] }) },
    sessions: {
      async update({ message }) {
        const session = id(7000 + Object.keys(sessions).length);
        sessions[session] = JSON.stringify(Object.entries(JSONS).find(([start]) => message.startsWith(start))[1]);
        return { id: session };
      },
      retrieve: async () => ({ status: options.ai ?? 'completed', credits_used: 6, error: options.why && { code: options.why } }),
      queryEvents: async ({ session_id }) => ({ results: [{ type: 'agent.message', content: [{ type: 'text', text: sessions[session_id] }] }] }),
    },
  };
  await p.context.route(`${address}**`, async (route) => {
    const row = readRow(JSON.parse(route.request().postData()));
    calls.push(row);
    if (options.offline) return route.abort();
    await route.fulfill({ status: 202, body: '' });
    if (options.asleep) return;
    for (let i = 0; i < 50 && !rows[row]; i++) await new Promise((done) => setTimeout(done, 20));
    await help(notion, row, { helper: id(1), notes: id(2), ...(!options.noAgent && { agent: id(3) }) }, (ms) => new Promise((done) => setTimeout(done, ms / 50))).catch((error) => console.warn('helper:', error.message));
  });
  return { bodies, rows, calls, sessions, options };
}
