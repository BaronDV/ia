/** Photos on their way to a date. A block can't upload files, so a helper in the same Worker saves them. */
import { HELPER } from '../../../src/helper';
import { arrived, photoColumn } from './data';
import { isHeic, openHeic } from './heic';

const address: string = HELPER || import.meta.env.VITE_PHOTO_HELPER || '';
export const canUpload = address !== '';

/** A photo ready to send. `look` is a small copy to show until Notion has the real one. */
export type Ready = { look: string; data: string };
export type Waiting = Ready & { id: string; name: string; failed: boolean };
export const waiting: Waiting[] = [];
export const waitingFor = (id: string) => waiting.filter((w) => w.id === id);

/** Notion refuses anything over 768 KB. This leaves room for the rest of the message. */
const MOST = 768 * 1024 - 2000;
const SIZES: [longest: number, quality: number][] = [[2048, 0.84], [2048, 0.74], [1920, 0.66], [1600, 0.6], [1280, 0.5], [900, 0.4]];

/** Drawing it again makes it small enough, and leaves out where it was taken. */
function draw(image: ImageBitmap, longest: number, quality: number) {
  const scale = Math.min(1, longest / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ink = canvas.getContext('2d')!;
  // A JPEG can't be see-through.
  ink.fillStyle = '#fff';
  ink.fillRect(0, 0, canvas.width, canvas.height);
  ink.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality);
}
/** Most browsers can't open an iPhone's own format themselves. That takes a moment, so `slow` can say so first. */
async function opened(file: Blob, slow: () => void) {
  try {
    return await createImageBitmap(file);
  } catch (error) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isHeic(bytes)) throw error;
    slow();
    await pause(50); // opening it holds the screen still, so let the words appear
    return openHeic(bytes);
  }
}
async function prepare(file: Blob, slow: () => void): Promise<Ready> {
  const image = await opened(file, slow);
  try {
    for (const [longest, quality] of SIZES) {
      const data = draw(image, longest, quality).split(',')[1]!;
      if (data.length <= MOST) return { data, look: draw(image, 400, 0.7) };
    }
    throw new Error('Too large');
  } finally {
    image.close();
  }
}

let changed = () => {};
let failed = (_w: Waiting) => {};
export function onUploads(onChange: () => void, onFail: (w: Waiting) => void) {
  changed = onChange;
  failed = onFail;
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** The helper's answer can't be read from here, so a photo counts as saved once Notion shows it on the date. */
async function send(w: Waiting) {
  await fetch(address, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ page: w.id, column: photoColumn(), name: w.name, data: w.data }) });
  for (let i = 0; i < 25; i++) {
    await pause(1500);
    if (await arrived(w.id, w.name)) return;
  }
  throw new Error('It never arrived');
}

let busy = false;
/** One at a time, so each is added after the last. */
async function work() {
  if (busy) return;
  busy = true;
  for (let w; (w = waiting.find((one) => !one.failed)); ) {
    try {
      await send(w);
      waiting.splice(waiting.indexOf(w), 1);
    } catch (error) {
      console.warn(error);
      w.failed = true;
      failed(w);
    }
    changed();
  }
  busy = false;
}

/** Opens each file in turn. Returns how many weren't photos it could open. */
export async function prepareAll(files: File[], each: (photo: Ready) => void, slow = () => {}) {
  let unreadable = 0;
  for (const file of files) {
    try {
      each(await prepare(file, slow));
    } catch (error) {
      console.warn(error);
      unreadable++;
    }
  }
  return unreadable;
}
export function upload(id: string, day: string, photo: Ready) {
  const code = [...crypto.getRandomValues(new Uint8Array(4))].map((n) => n.toString(16).padStart(2, '0')).join('');
  waiting.push({ id, name: `${day || 'photo'} ${code}.jpg`, failed: false, ...photo });
  changed();
  void work();
}
export function retry(id: string) {
  for (const w of waitingFor(id)) w.failed = false;
  changed();
  void work();
}
