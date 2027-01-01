/** The dates two people have been on, live from one database. */
import { NotionDataSource } from '@notionhq/custom-blocks/data-sources';
import { openPage } from '@notionhq/custom-blocks/navigation';
import type { NotionPagePropertyWrites } from '@notionhq/custom-blocks/pages';
import { archive, date, idOf, onDay, put, text, title, words } from '../../today/src/data';

export type Photo = { name: string; url: string };
/** What you can write. Photos are added separately. */
export type Words = { name: string; day: string; place: string; first: string; second: string };
export type Outing = Words & { id: string; photos: Photo[] };

export const state = {
  /** Newest first. */
  dates: [] as Outing[],
  /** The note columns as they're named in Notion, such as "Sam's note". Empty when one isn't connected. */
  labels: { first: '', second: '' },
  loaded: false,
  error: '',
  /** True when Notion holds more dates than it will send. */
  partial: false,
};
const source = () => NotionDataSource.fromKey('dates');

/* ---------- Photos ---------- */
type Row = Parameters<typeof text>[0]['data'];
const NOT_A_PHOTO = /\.(mp4|mov|m4v|webm|avi|mp3|m4a|wav|pdf|zip|docx?|xlsx?|pptx?)$/i;
function photosIn(row: Pick<Row, 'getPropertyByKey'>): Photo[] {
  const p = row.getPropertyByKey('photos');
  if (p?.type !== 'files') return [];
  return (p.files ?? []).flatMap((f) => {
    if (f.type === 'unavailable') return [];
    const url = f.type === 'file' ? f.file.url : f.external.url;
    return NOT_A_PHOTO.test(f.name) || NOT_A_PHOTO.test(pathOf(url)) ? [] : [{ name: f.name, url }];
  });
}
/** The same photo gets a newly signed address each time Notion sends it, so compare only this part. */
export const pathOf = (url: string) => url.split(/[?#]/)[0]!;
export const sameAs = (o: Outing) => JSON.stringify({ ...o, photos: o.photos.map((p) => pathOf(p.url)) });

/** Addresses stop working after a while. This asks Notion for new ones. */
export async function freshPhotos(id: string): Promise<Photo[]> {
  const result = await source().page(id).get();
  return result.status === 'success' ? photosIn(result.data) : [];
}
let column = '';
/** What the photo column is called in Notion. */
export const photoColumn = () => column;
/** Whether Notion has this photo on the date yet. If it does, the date shows it from now on. */
export async function arrived(id: string, name: string) {
  const o = state.dates.find((d) => d.id === id);
  if (o?.photos.some((p) => p.name === name)) return true;
  const photos = await freshPhotos(id).catch(() => []);
  if (!photos.some((p) => p.name === name)) return false;
  state.dates = state.dates.map((d) => (d.id === id ? { ...d, photos } : d));
  return true;
}

/* ---------- Reading ---------- */
const FIX: Record<string, string> = {
  grant_required: 'This page needs your OK to use your dates. Choose Review access, then allow it.',
  unmapped_data_source: "This page isn't connected to your dates yet. Open its settings and choose Data access.",
  unmapped_property: 'A column this page needs is missing. Open its settings and choose Data access.',
  data_source_inaccessible: "Your Notion account can't open these dates.",
};
const newestFirst = (a: Outing, b: Outing) => b.day.localeCompare(a.day);
let changed = () => {};

export function watch(onChange: () => void) {
  changed = onChange;
  source().subscribe((binding) => {
    if (binding.status === 'error' || binding.type !== 'available') return;
    const label = (key: string) => binding.getPropertyByKey(key)?.name ?? '';
    state.labels = { first: label('first'), second: label('second') };
    column = label('photos');
    changed();
  });
  source()
    .createQuery({ sorts: [{ key: 'day', direction: 'descending' }] })
    .subscribe({
      limit: 999,
      onSnapshot(snapshot) {
        if (snapshot.status === 'error') {
          console.error(`${snapshot.error.code}: ${snapshot.error.message}`);
          state.error = FIX[snapshot.error.code] ?? "Your dates didn't load. Close this page and open it again.";
        } else if (snapshot.status === 'success') {
          state.error = '';
          state.loaded = true;
          state.partial = snapshot.hasMore === true;
          state.dates = snapshot.items
            .map((item) => ({ id: idOf(item), name: text(item, 'name'), day: date(item, 'day'), place: text(item, 'place'), first: text(item, 'first'), second: text(item, 'second'), photos: photosIn(item.data) }))
            // A row someone has only just started in Notion has neither.
            .filter((o) => o.name || o.photos.length)
            .sort(newestFirst);
        } else return;
        changed();
      },
    });
}

/* ---------- Saving ---------- */
/** Sends only what changed, so two people can write in the same date at once. */
export async function saveDate(before: Outing | null, now: Words): Promise<string> {
  const properties: NotionPagePropertyWrites = {};
  const differs = (key: keyof Words) => now[key] !== (before?.[key] ?? '');
  if (differs('name')) properties.name = title(now.name);
  if (differs('day')) properties.day = onDay(now.day);
  for (const key of ['place', 'first', 'second'] as const) if (differs(key)) properties[key] = words(now[key]);
  if (before && !Object.keys(properties).length) return before.id;
  const id = await put('dates', before?.id ?? null, properties);
  const changes = Object.fromEntries(Object.keys(properties).map((key) => [key, now[key as keyof Words]]));
  const known = state.dates.find((o) => o.id === id);
  state.dates = [...state.dates.filter((o) => o !== known), known ? { ...known, ...changes } : { ...now, id, photos: [] }].sort(newestFirst);
  changed();
  return id;
}
/** Moves a date to Notion's archive, or brings it back. */
export async function archiveDate(o: Outing, isArchived: boolean) {
  await archive('dates', o.id, isArchived);
  state.dates = [...state.dates.filter((other) => other.id !== o.id), ...(isArchived ? [] : [o])].sort(newestFirst);
  changed();
}
export async function openInNotion(id: string) {
  const result = await openPage(source().page(id), { mode: 'center_peek' });
  if (result.status === 'error') {
    console.error(`${result.error.code}: ${result.error.message}`);
    throw new Error("Notion can't open it from here. Open this date from your list in Notion instead.");
  }
}
