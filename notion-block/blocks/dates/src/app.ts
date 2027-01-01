import { togetherFor, monthsBetween } from '../../guide/src/months';
import { add, nice, today } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { byId, close, field, message, open, openSheet, removeButton, sheet, toast, valid } from '../../today/src/ui';
import { archiveDate, freshPhotos, openInNotion, pathOf, sameAs, saveDate, state, watch, type Outing, type Photo } from './data';

let root: HTMLElement;
let since = '';
const WHO = ['first', 'second'] as const;
type Who = (typeof WHO)[number];

/** Says so when a date falls on the day a new month together starts. */
function monthsOn(day: string) {
  if (!since || day <= since) return '';
  const months = monthsBetween(since, day);
  return months > monthsBetween(since, add(day, -1)) ? togetherFor(months) : '';
}
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const attempt = (run: Promise<unknown>) => void run.catch((error) => toast(message(error)));

/* ---------- Photos ---------- */
/** One photo. If its address has stopped working, it asks Notion for a new one, once. */
function picture(o: Outing, photo: Photo, alt: string) {
  const img = h('img', { src: photo.url, alt, loading: 'lazy', decoding: 'async', draggable: 'false' });
  let asked = false;
  img.addEventListener('error', async () => {
    const again = asked ? undefined : (await freshPhotos(o.id).catch(() => [])).find((p) => pathOf(p.url) === pathOf(photo.url));
    asked = true;
    if (again && again.url !== photo.url) img.src = photo.url = again.url;
    else img.replaceWith(h('span', { class: 'missing' }, "This photo didn't load"));
  });
  return img;
}

const viewer = () => byId('viewer') as HTMLDialogElement;
/** Full screen, and you swipe from one to the next. */
function openViewer(o: Outing, start: number) {
  const total = o.photos.length;
  const count = h('span', { role: 'status' }, `${start + 1} of ${total}`);
  const strip = h('div', { class: 'strip', tabindex: '0', role: 'group', 'aria-label': 'Swipe for more photos' }, o.photos.map((photo, i) => h('div', null, picture(o, photo, `${o.name}, photo ${i + 1} of ${total}`))));
  strip.addEventListener('scroll', () => {
    const now = `${Math.round(strip.scrollLeft / strip.clientWidth) + 1} of ${total}`;
    if (count.textContent !== now) count.textContent = now;
  });
  viewer().replaceChildren(h('div', { class: 'top' }, h('button', { type: 'button', onclick: () => viewer().close() }, 'Close'), total > 1 && count), strip);
  viewer().showModal();
  strip.scrollLeft = start * strip.clientWidth;
}

/* ---------- One date ---------- */
/** What the open date looked like when it was drawn. */
let shown = '';
const whole = (day: string) => nice(day, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

function openDate(id: string) {
  const o = state.dates.find((d) => d.id === id);
  if (!o) return close();
  const months = monthsOn(o.day);
  openSheet(
    o.name || 'Untitled date',
    { label: 'Edit', run: () => edit(o) },
    h('p', { class: 'soft' }, [o.day && whole(o.day), o.place].filter(Boolean).join(' · ')),
    months && h('p', { class: 'milestone' }, months),
    o.photos.length > 0 &&
      h('div', { class: 'photos' }, o.photos.map((photo, i) => h('button', { type: 'button', 'aria-label': `Open photo ${i + 1} of ${o.photos.length}`, onclick: () => openViewer(o, i) }, picture(o, photo, '')))),
    h(
      'div',
      { class: 'adder' },
      h('button', { type: 'button', class: 'pill', onclick: () => attempt(openInNotion(o.id)) }, 'Add photos'),
      !o.photos.length && h('p', { class: 'soft small' }, 'This opens the date in Notion. Tap Photos there and choose some from your phone. They show up here when you come back.'),
    ),
    WHO.filter((who) => state.labels[who]).map((who) =>
      h(
        'section',
        { class: `note ${who}` },
        h('h3', null, state.labels[who]),
        o[who] ? h('p', null, o[who]) : h('button', { type: 'button', class: 'quiet', onclick: () => edit(o, who) }, 'Write something'),
      ),
    ),
  );
  open.detail = id;
  shown = sameAs(o);
}

/* ---------- Adding and editing ---------- */
function edit(before: Outing | null, focus?: Who) {
  const name = h('input', { id: 'date-name', required: true, maxlength: 120, value: before?.name, placeholder: 'Pizza by the river', autocomplete: 'off' });
  const day = h('input', { id: 'date-day', type: 'date', required: true, value: before ? before.day : today() });
  const place = h('input', { id: 'date-place', maxlength: 200, value: before?.place, autocomplete: 'off' });
  const notes = { first: h('textarea', { id: 'date-first', rows: 2, maxlength: 2000 }, before?.first), second: h('textarea', { id: 'date-second', rows: 2, maxlength: 2000 }, before?.second) };
  openSheet(
    before ? 'Edit this date' : 'New date',
    {
      label: 'Save',
      async run() {
        name.setCustomValidity(name.value.trim() ? '' : 'Write what you did.');
        if (!valid(name, day)) return;
        const id = await saveDate(before, { name: name.value.trim(), day: day.value, place: place.value.trim(), first: notes.first.value.trim(), second: notes.second.value.trim() });
        openDate(id);
        sheet().scrollTop = 0;
        if (!before) toast('Saved');
      },
    },
    field('What you did', name),
    h('div', { class: 'two' }, field('Day', day), field('Where', place)),
    WHO.filter((who) => state.labels[who]).map((who) => h('div', { class: `write ${who}` }, field(state.labels[who], notes[who]))),
    before &&
      removeButton('Remove this date', 'Tap again to remove it', async () => {
        await archiveDate(before, true);
        close();
        toast('Removed', 'Undo', () => attempt(archiveDate(before, false)));
      }),
  );
  if (focus) notes[focus].focus();
  else sheet().scrollTop = 0;
}

/* ---------- All the dates ---------- */
/** Kept until a date changes, so photos don't load again each time Notion sends the list. */
const cards = new Map<string, { as: string; el: HTMLElement }>();
function card(o: Outing) {
  const as = sameAs(o) + state.labels.first + state.labels.second;
  const known = cards.get(o.id);
  if (known?.as === as) return known.el;
  const months = monthsOn(o.day);
  const more = o.photos.length;
  const el = h(
    'li',
    null,
    h('time', { datetime: o.day, 'aria-label': o.day && whole(o.day) }, o.day && [h('span', null, nice(o.day, { month: 'short' })), h('b', null, nice(o.day, { day: 'numeric' })), h('span', null, o.day.slice(0, 4))]),
    h(
      'article',
      { class: 'card' },
      more > 0 && h('div', { class: 'shot' }, picture(o, o.photos[0]!, ''), more > 1 && h('span', { class: 'count' }, plural(more, 'photo'))),
      h('h2', null, h('button', { type: 'button', onclick: () => (openDate(o.id), (sheet().scrollTop = 0)) }, o.name || 'Untitled date')),
      months && h('p', { class: 'milestone' }, months),
      WHO.filter((who) => state.labels[who] && o[who]).map((who) => h('p', { class: `said ${who}` }, h('span', { class: 'unseen' }, `${state.labels[who]}: `), o[who])),
    ),
  );
  cards.set(o.id, { as, el });
  return el;
}

function render() {
  const months = since && monthsBetween(since, today());
  const plus = h('button', { type: 'button', class: 'new', 'aria-label': 'Add a date', onclick: () => edit(null) }, icon('plus'));
  const list = state.dates.map(card);
  root.replaceChildren(
    h(
      'header',
      null,
      h('div', null, h('h1', null, 'Our dates'), plus),
      h('p', { class: 'soft' }, [state.dates.length > 0 && plural(state.dates.length, 'date'), months && togetherFor(months)].filter(Boolean).join(' · ')),
    ),
    ...(state.error ? [h('p', { class: 'bad', role: 'alert' }, state.error)] : []),
    ...(list.length
      ? [h('ol', null, list)]
      : state.loaded
        ? [h('div', { class: 'empty' }, h('p', { class: 'lead' }, 'Your first date goes here. Add what you did, a few photos, and a note from each of you.'), h('button', { type: 'button', class: 'pill strong', onclick: () => edit(null) }, 'Add a date'))]
        : state.error
          ? []
          : [h('p', { class: 'soft' }, 'Opening your dates…')]),
    ...(state.partial ? [h('p', { class: 'soft small' }, 'Older dates are in Notion. Only the newest 999 show here.')] : []),
  );
}

export function start(el: HTMLElement, sinceDay = '') {
  root = el;
  since = sinceDay;
  sheet().addEventListener('close', () => (open.detail = null));
  watch(() => {
    render();
    const o = open.detail && state.dates.find((d) => d.id === open.detail);
    // Photos added in Notion appear in the open date as soon as they arrive.
    if (o && sheet().open && !viewer().open && sameAs(o) !== shown) openDate(o.id);
  });
  render();
}
