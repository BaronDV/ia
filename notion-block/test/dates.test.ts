import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = { page: { target: { pageId: string } }; data: any };
const notion = vi.hoisted(() => ({
  push: (() => {}) as (snapshot: any) => void,
  bind: (() => {}) as (binding: any) => void,
  updated: [] as { id: string; args: any }[],
  created: [] as any[],
  get: {} as any,
  open: {} as any,
}));
vi.mock('@notionhq/custom-blocks/data-sources', () => ({
  NotionDataSource: {
    fromKey: () => ({
      subscribe: (run: any) => void (notion.bind = run),
      createQuery: () => ({ subscribe: ({ onSnapshot }: any) => void (notion.push = onSnapshot) }),
      page: (id: string) => ({ get: async () => notion.get, updateByKey: async (args: any) => (notion.updated.push({ id, args }), { status: 'success' }) }),
    }),
  },
}));
vi.mock('@notionhq/custom-blocks/pages', () => ({
  createPage: async ({ properties }: any) => (notion.created.push(properties), { status: 'success', page: { target: { pageId: 'new' } } }),
}));
vi.mock('@notionhq/custom-blocks/navigation', () => ({ openPage: async () => notion.open }));

const words = (s: string) => ({ type: 'rich_text', richText: s ? [{ plainText: s }] : [] });
const file = (name: string, url = `https://files.example/${name}?sign=1`) => ({ type: 'file', name, file: { url } });
const row = (id: string, name: string, day: string | null, more: Record<string, any> = {}): Row => {
  const props: Record<string, any> = { name: { type: 'title', title: name ? [{ plainText: name }] : [] }, day: { type: 'date', date: day && { start: day } }, ...more };
  return { page: { target: { pageId: id } }, data: { getPropertyByKey: (key: string) => props[key] ?? null } };
};
const send = (...items: Row[]) => notion.push({ status: 'success', items, hasMore: false });

let data: typeof import('../blocks/dates/src/data');
beforeEach(async () => {
  vi.resetModules();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  notion.updated.length = notion.created.length = 0;
  data = await import('../blocks/dates/src/data');
  data.watch(() => {});
});

describe('dates from Notion', () => {
  it('come newest first, without rows nobody has filled in', () => {
    send(row('a', 'Lunch', '2027-01-02'), row('b', 'Hike', '2027-03-01'), row('c', '', null), row('d', '', '2027-02-01', { photos: { type: 'files', files: [file('a.jpg')] } }));
    expect(data.state.dates.map((o) => o.id)).toEqual(['b', 'd', 'a']);
  });
  it('show photos only', () => {
    const files = [file('IMG_1.HEIC'), file('clip.MOV'), { type: 'unavailable', name: 'x.jpg' }, { type: 'external', name: 'web', external: { url: 'https://files.example/w.png' } }, file('menu', 'https://files.example/menu.pdf?sign=2')];
    send(row('a', 'Lunch', '2027-01-02', { photos: { type: 'files', files } }));
    expect(data.state.dates[0]!.photos.map((p) => p.name)).toEqual(['IMG_1.HEIC', 'web']);
  });
  it('count as the same when only the signed addresses change', () => {
    const at = (sign: number) => (send(row('a', 'Lunch', '2027-01-02', { photos: { type: 'files', files: [file('a.jpg', `https://files.example/a.jpg?sign=${sign}`)] } })), data.sameAs(data.state.dates[0]!));
    expect(at(1)).toBe(at(2));
  });
  it('get new addresses when the old ones stop working', async () => {
    notion.get = { status: 'success', data: row('a', 'Lunch', null, { photos: { type: 'files', files: [file('a.jpg', 'https://files.example/a.jpg?sign=9')] } }).data };
    expect(await data.freshPhotos('a')).toEqual([{ name: 'a.jpg', url: 'https://files.example/a.jpg?sign=9' }]);
    notion.get = { status: 'error', error: { code: 'x', message: '' } };
    expect(await data.freshPhotos('a')).toEqual([]);
  });
  it('use the names your own columns have', () => {
    notion.bind({ status: 'success', type: 'available', getPropertyByKey: (key: string) => (key === 'first' ? { name: "Sam's note" } : null) });
    expect(data.state.labels).toEqual({ first: "Sam's note", second: '' });
  });
});

describe('saving a date', () => {
  const now = { name: 'Lunch', day: '2027-01-02', place: '', first: 'Mine', second: '' };
  it('sends only what changed, so the other person’s note is safe', async () => {
    send(row('a', 'Lunch', '2027-01-02', { first: words('Old') }));
    const before = { ...data.state.dates[0]! };
    // The other phone writes while this one is editing.
    send(row('a', 'Lunch', '2027-01-02', { first: words('Old'), second: words('Theirs') }));
    await data.saveDate(before, now);
    expect(Object.keys(notion.updated[0]!.args.properties)).toEqual(['first']);
    expect(data.state.dates[0]).toMatchObject({ first: 'Mine', second: 'Theirs' });
  });
  it('sends nothing when nothing changed', async () => {
    send(row('a', 'Lunch', '2027-01-02', { first: words('Mine') }));
    expect(await data.saveDate(data.state.dates[0]!, now)).toBe('a');
    expect(notion.updated).toEqual([]);
  });
  it('can clear a note', async () => {
    send(row('a', 'Lunch', '2027-01-02', { first: words('Mine') }));
    await data.saveDate(data.state.dates[0]!, { ...now, first: '' });
    expect(notion.updated[0]!.args.properties.first.richText).toEqual([]);
  });
  it('adds a new one in its place by day', async () => {
    send(row('a', 'Hike', '2027-03-01'), row('b', 'Coffee', '2026-12-01'));
    await data.saveDate(null, now);
    expect(Object.keys(notion.created[0])).toEqual(['name', 'day', 'first']);
    expect(data.state.dates.map((o) => o.id)).toEqual(['a', 'new', 'b']);
  });
});

it('says what to do when Notion can’t open the date', async () => {
  notion.open = { status: 'error', error: { code: 'navigation_unavailable', message: '' } };
  await expect(data.openInNotion('a')).rejects.toThrow('Open this date from your list in Notion instead.');
});
