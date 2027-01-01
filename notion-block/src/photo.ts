/** Saves a photo picked in the journal onto its date. Runs in Notion, not in the block. */
import type { Client } from '@notionhq/client';

/** One photo, as the block sends it. `column` is the photo column's name in Notion. */
export type Sent = { page: string; column: string; name: string; data: string };
type Api = Pick<Client, 'pages' | 'fileUploads'>;
type Wait = (ms: number) => Promise<unknown>;
type Keep = { type: 'file'; name: string; file: { url: string; expiry_time?: string } } | { type: 'external'; name: string; external: { url: string } };

const UUID = /^[0-9a-f]{8}-?([0-9a-f]{4}-?){3}[0-9a-f]{12}$/i;

/** Anything that isn't a small JPEG for one page is ignored. */
export function read(body: unknown): Sent | null {
  const { page, column, name, data } = (body ?? {}) as Partial<Record<keyof Sent, unknown>>;
  if (typeof page !== 'string' || !UUID.test(page)) return null;
  if (typeof column !== 'string' || !column || typeof name !== 'string' || !/^[\w -]{1,80}\.jpg$/.test(name)) return null;
  // Every JPEG starts with these three bytes.
  if (typeof data !== 'string' || !data.startsWith('/9j/') || !/^[\w+/]+={0,2}$/.test(data)) return null;
  return { page, column, name, data };
}

/** A date saved a moment ago can take a few seconds to open. */
async function opened(notion: Api, page: string, wait: Wait) {
  for (let tries = 0; ; tries++) {
    try {
      return await notion.pages.retrieve({ page_id: page });
    } catch (error) {
      if ((error as { code?: string }).code !== 'object_not_found' || tries === 3) throw error;
      await wait(2000);
    }
  }
}
async function photosOn(notion: Api, { page, column }: Sent, wait: Wait, list?: string) {
  const found = await opened(notion, page, wait);
  const from = 'parent' in found && found.parent.type === 'data_source_id' ? found.parent.data_source_id : '';
  if (list && from.replaceAll('-', '') !== list.replaceAll('-', '')) throw new Error('That page is not in the list of dates');
  const property = 'properties' in found ? found.properties[column] : undefined;
  if (property?.type !== 'files') throw new Error('That page has no photo column with this name');
  return property.files;
}

/**
 * Adds the photo after the ones already there. Notion replaces the whole list on every change, so this looks
 * again afterwards, in case someone else added a photo at the same moment. With `list`, it only touches pages in
 * that list.
 */
export async function savePhoto(notion: Api, sent: Sent, wait: Wait = (ms) => new Promise((done) => setTimeout(done, ms)), list?: string) {
  let upload: string | undefined;
  for (let attempt = 0; attempt < 4; attempt++) {
    const files = await photosOn(notion, sent, wait, list);
    if (files.some((f) => f.name === sent.name)) return;
    if (!upload) {
      const made = await notion.fileUploads.create({ mode: 'single_part', filename: sent.name, content_type: 'image/jpeg' });
      await notion.fileUploads.send({ file_upload_id: made.id, file: { filename: sent.name, data: new Blob([Buffer.from(sent.data, 'base64')], { type: 'image/jpeg' }) } });
      upload = made.id;
      // Uploading takes a moment, so start from the newest list.
      continue;
    }
    const kept = files.flatMap((f): Keep[] => {
      if ('file' in f && f.file) return [{ type: 'file', name: f.name, file: f.file }];
      return 'external' in f && f.external ? [{ type: 'external', name: f.name, external: f.external }] : [];
    });
    // Never save a list that would drop something.
    if (kept.length !== files.length) throw new Error('A file on this page could not be kept, so nothing was changed');
    await notion.pages.update({ page_id: sent.page, properties: { [sent.column]: { type: 'files', files: [...kept, { type: 'file_upload', name: sent.name, file_upload: { id: upload } }] } } });
    await wait(400 + Math.random() * 800);
  }
  if (!(await photosOn(notion, sent, wait, list)).some((f) => f.name === sent.name)) throw new Error('The photo did not stay on the page');
}
