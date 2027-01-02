/** iPhones save photos as HEIC, which only Apple's own browsers can open. This opens them everywhere else. */

/** Every file in this family says so in its first bytes, whatever its name is. */
export const isHeic = (start: Uint8Array) => /^....ftyp(hei[cxms]|hev[cxms]|mif[12]|msf1)/s.test(String.fromCharCode(...start.subarray(0, 12)));

/** iPhones also save more vivid colours (Display P3) and name them near the start. Without this, photos look dull. */
const VIVID = /D\x00i\x00s\x00p\x00l\x00a\x00y\x00 \x00P\x003|colrnclx\x00\x0c/;
export const isVivid = (bytes: Uint8Array) => VIVID.test(new TextDecoder('latin1').decode(bytes.subarray(0, 200_000)));

type Found = { is_primary(): boolean; get_width(): number; get_height(): number; display(into: ImageData, done: (drawn: ImageData | null) => void): void; free(): void };
type Reader = { HeifDecoder: new () => { decode(file: Uint8Array): Found[] } };
let reader: Promise<Reader> | undefined;
/** About 1.5 MB, so it's only fetched when someone picks such a photo. */
async function load(): Promise<Reader> {
  const [{ default: make }, wasm] = await Promise.all([import('libheif-js/libheif-wasm/libheif.js'), import('libheif-js/libheif-wasm/libheif.wasm?url')]);
  const answer = await fetch(wasm.default);
  if (!answer.ok) throw new Error(`The HEIC reader didn't load: ${answer.status}`);
  return make({ wasmBinary: await answer.arrayBuffer() }) as unknown as Reader;
}

export async function openHeic(bytes: Uint8Array): Promise<ImageBitmap> {
  reader ??= load();
  reader.catch(() => (reader = undefined));
  const found = new (await reader).HeifDecoder().decode(bytes);
  try {
    const photo = found.find((one) => one.is_primary()) ?? found[0];
    if (!photo) throw new Error('No photo in this file');
    const into = new ImageData(photo.get_width(), photo.get_height(), { colorSpace: isVivid(bytes) ? 'display-p3' : 'srgb' });
    await new Promise<void>((done, fail) => photo.display(into, (drawn) => (drawn ? done() : fail(new Error("This photo couldn't be opened")))));
    return await createImageBitmap(into);
  } finally {
    for (const one of found) one.free();
  }
}
