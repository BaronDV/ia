import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isHeic, isVivid } from '../blocks/dates/src/heic';
import { HEIC } from '../e2e/photos.mjs';
import { read, savePhoto, type Sent } from '../src/photo';

const page = '00000000-0000-4000-8000-0000000000e1';
const sent = (name: string): Sent => ({ page, column: 'Photos', name, data: '/9j/AAAA' });
const hosted = (name: string) => ({ type: 'file', name, file: { url: `https://files.example/${name}?sign=1`, expiry_time: 'soon' } });
const no = async () => {};

let files: any[];
let uploads: string[];
/** Called just before a change is stored, to let someone else get in first. */
let meanwhile: () => void;
const notion = {
  pages: {
    retrieve: async () => ({ properties: { Photos: { type: 'files', files: [...files] }, Name: { type: 'title' } } }),
    update: vi.fn(async ({ properties }: any) => {
      files = properties.Photos.files.map((f: any) => (f.type === 'file_upload' ? hosted(f.name) : f));
      meanwhile();
    }),
  },
  fileUploads: { create: async ({ filename }: any) => (uploads.push(filename), { id: `up-${uploads.length}` }), send: async () => ({}) },
} as any;
beforeEach(() => {
  files = [hosted('old.jpg'), { type: 'external', name: 'web', external: { url: 'https://files.example/w.png' } }];
  uploads = [];
  meanwhile = () => {};
  notion.pages.update.mockClear();
});
const names = () => files.map((f) => f.name);

describe('the photo helper', () => {
  it('adds a photo after the ones already there', async () => {
    await savePhoto(notion, sent('new.jpg'), no);
    expect(names()).toEqual(['old.jpg', 'web', 'new.jpg']);
    expect(files[1].external.url).toBe('https://files.example/w.png');
  });
  it('does not add the same photo twice', async () => {
    await savePhoto(notion, sent('new.jpg'), no);
    await savePhoto(notion, sent('new.jpg'), no);
    expect(names()).toEqual(['old.jpg', 'web', 'new.jpg']);
    expect(uploads).toHaveLength(1);
  });
  it('only touches pages in its own list, when it knows which one that is', async () => {
    await expect(savePhoto(notion, sent('new.jpg'), no, 'another-list')).rejects.toThrow('not in the list');
    expect(uploads).toEqual([]);
    notion.pages.retrieve = async () => ({ parent: { type: 'data_source_id', data_source_id: 'the-dates' }, properties: { Photos: { type: 'files', files: [...files] } } });
    await savePhoto(notion, sent('new.jpg'), no, 'thedates');
    expect(names()).toContain('new.jpg');
  });
  it('tries again when another change replaces its own', async () => {
    let once = true;
    meanwhile = () => once && ((once = false), (files = [hosted('old.jpg'), hosted('theirs.jpg')]));
    await savePhoto(notion, sent('new.jpg'), no);
    expect(names()).toEqual(['old.jpg', 'theirs.jpg', 'new.jpg']);
    expect(uploads).toHaveLength(1);
  });
  it('says so when the photo never stays', async () => {
    meanwhile = () => (files = [hosted('old.jpg')]);
    await expect(savePhoto(notion, sent('new.jpg'), no)).rejects.toThrow('did not stay');
  });
  it('changes nothing if it would lose a file it does not understand', async () => {
    files.push({ type: 'something_new', name: 'odd' });
    await expect(savePhoto(notion, sent('new.jpg'), no)).rejects.toThrow('nothing was changed');
    expect(notion.pages.update).not.toHaveBeenCalled();
  });
  it('waits for a date saved a moment ago', async () => {
    const { retrieve } = notion.pages;
    let missing = 2;
    notion.pages.retrieve = async () => {
      if (missing-- > 0) throw Object.assign(new Error('not yet'), { code: 'object_not_found' });
      return retrieve();
    };
    await savePhoto(notion, sent('new.jpg'), no);
    notion.pages.retrieve = retrieve;
    expect(names()).toEqual(['old.jpg', 'web', 'new.jpg']);
  });
  it('refuses a page without that column', async () => {
    await expect(savePhoto(notion, { ...sent('new.jpg'), column: 'Name' }, no)).rejects.toThrow('no photo column');
  });
});

describe('what the helper accepts', () => {
  it('is a named JPEG for one page', () => {
    expect(read(sent('2027-01-02 0a1b2c3d.jpg'))).toEqual(sent('2027-01-02 0a1b2c3d.jpg'));
  });
  it.each([
    ['nothing', undefined],
    ['another address', { ...sent('a.jpg'), page: '../users' }],
    ['another kind of file', { ...sent('a.jpg'), data: 'iVBORw0KGgo=' }],
    ['something hidden in the data', { ...sent('a.jpg'), data: '/9j/<script>' }],
    ['a name with a path', { ...sent('a.jpg'), name: '../a.jpg' }],
    ['no column', { ...sent('a.jpg'), column: '' }],
  ])('is not %s', (_what, body) => expect(read(body)).toBeNull());
});

describe("an iPhone's own photos", () => {
  const bytes = (data: string) => new Uint8Array(Buffer.from(data, 'base64'));
  const starts = (brand: string) => isHeic(new TextEncoder().encode(`\0\0\0\x18ftyp${brand}rest`));
  it('are known by what is in them, not by their name', () => {
    expect([HEIC.side, HEIC.plain].map((data) => isHeic(bytes(data)))).toEqual([true, true]);
    expect(['heic', 'heix', 'mif1', 'avif', 'mp42', 'qt  '].map(starts)).toEqual([true, true, true, false, false, false]);
    expect(isHeic(bytes('/9j/4AAQSkZJRgABAQ=='))).toBe(false);
    expect(isHeic(new Uint8Array())).toBe(false);
  });
  it('keep their more vivid colours', () => {
    expect([HEIC.side, HEIC.plain].map((data) => isVivid(bytes(data)))).toEqual([true, false]);
  });
});
