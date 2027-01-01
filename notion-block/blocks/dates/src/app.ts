import { togetherFor, monthsBetween } from '../../guide/src/months';
import { add, nice, today } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { byId, close, field, message, open, openSheet, removeButton, sheet, toast, valid } from '../../today/src/ui';
import { archiveDate, freshPhotos, openInNotion, pathOf, sameAs, saveDate, state, watch, type Outing, type Photo } from './data';
import { canUpload, onUploads, prepareAll, retry, upload, waitingFor, type Ready } from './uploads';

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

/** Opens the phone's photos. `start` says what to do with each photo picked this time. */
function photoButton(start: () => ((photo: Ready) => void) | null) {
  let busy = Promise.resolve();
  const input = h('input', { type: 'file', accept: 'image/*', multiple: true });
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    input.value = '';
    const each = start();
    if (!each || !files.length) return;
    busy = busy.then(async () => {
      const unreadable = await prepareAll(files, each);
      if (unreadable) toast(`${unreadable === 1 ? "One of those isn't a photo" : `${unreadable} of those aren't photos`} this can open`);
    });
  });
  return { input, el: h('label', { class: 'pill choose' }, 'Add photos', input), done: () => busy };
}
/** One button for every open date, and never rebuilt, because the phone's photo picker reports back to it. */
const choose = photoButton(() => {
  const o = state.dates.find((d) => d.id === open.detail);
  return o ? (photo) => upload(o.id, o.day, photo) : null;
});
function adder(o: Outing) {
  const inNotion = (label: string, look: string) => h('button', { type: 'button', class: look, onclick: () => attempt(openInNotion(o.id)) }, label);
  if (!canUpload)
    return h('div', { class: 'adder' }, inNotion('Add photos', 'pill'), !o.photos.length && h('p', { class: 'soft small' }, 'This opens the date in Notion. Tap Photos there and choose some from your phone. They show up here when you come back.'));
  const mine = waitingFor(o.id);
  const stuck = mine.filter((w) => w.failed).length;
  const going = mine.length - stuck;
  return h(
    'div',
    { class: 'adder' },
    choose.el,
    h('p', { class: 'soft small', role: 'status' }, going > 0 && `Saving ${plural(going, 'photo')}. Keep this open until ${going === 1 ? "it's" : "they're"} done.`),
    stuck > 0 &&
      h('div', { class: 'stuck' }, h('p', null, `${plural(stuck, 'photo')} didn't save.`), h('button', { type: 'button', class: 'pill', onclick: () => retry(o.id) }, 'Try again'), inNotion('Add in Notion instead', 'quiet')),
  );
}
/** Everything that changes how an open date looks. */
const lookOf = (o: Outing) => sameAs(o) + waitingFor(o.id).map((w) => w.name + w.failed);

function openDate(id: string) {
  const o = state.dates.find((d) => d.id === id);
  if (!o) return close();
  const months = monthsOn(o.day);
  openSheet(
    o.name || 'Untitled date',
    { label: 'Edit', run: () => edit(o) },
    h('p', { class: 'soft' }, [o.day && whole(o.day), o.place].filter(Boolean).join(' · ')),
    months && h('p', { class: 'milestone' }, months),
    o.photos.length + waitingFor(o.id).length > 0 &&
      h(
        'div',
        { class: 'photos' },
        o.photos.map((photo, i) => h('button', { type: 'button', 'aria-label': `Open photo ${i + 1} of ${o.photos.length}`, onclick: () => openViewer(o, i) }, picture(o, photo, ''))),
        waitingFor(o.id).map((w) => h('div', { class: w.failed ? 'failed' : 'going' }, h('img', { src: w.look, alt: w.failed ? "A photo that didn't save" : 'A photo being saved' }))),
      ),
    adder(o),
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
  shown = lookOf(o);
}

/* ---------- Adding and editing ---------- */
/** Photos picked before the date is saved. */
function picks() {
  const ready: Ready[] = [];
  const row = h('div', { class: 'photos' });
  const count = h('p', { class: 'unseen', role: 'status' });
  const draw = () => {
    row.replaceChildren(
      ...ready.map((photo, i) =>
        h(
          'button',
          { type: 'button', 'aria-label': `Remove photo ${i + 1} of ${ready.length}`, onclick: () => (ready.splice(i, 1), draw(), button.input.focus({ preventScroll: true })) },
          h('img', { src: photo.look, alt: '' }),
          h('span', { class: 'remove' }, icon('plus')),
        ),
      ),
    );
    count.textContent = ready.length ? `${plural(ready.length, 'photo')} chosen` : '';
  };
  const button = photoButton(() => (photo) => (ready.push(photo), draw()));
  return { ready, done: button.done, el: h('div', { class: 'adder' }, row, button.el, count) };
}

function edit(before: Outing | null, focus?: Who) {
  const name = h('input', { id: 'date-name', required: true, maxlength: 120, value: before?.name, placeholder: 'Pizza by the river', autocomplete: 'off' });
  const day = h('input', { id: 'date-day', type: 'date', required: true, value: before ? before.day : today() });
  const place = h('input', { id: 'date-place', maxlength: 200, value: before?.place, autocomplete: 'off' });
  const notes = { first: h('textarea', { id: 'date-first', rows: 2, maxlength: 2000 }, before?.first), second: h('textarea', { id: 'date-second', rows: 2, maxlength: 2000 }, before?.second) };
  const photos = before || !canUpload ? null : picks();
  openSheet(
    before ? 'Edit this date' : 'New date',
    {
      label: 'Save',
      async run() {
        name.setCustomValidity(name.value.trim() ? '' : 'Write what you did.');
        if (!valid(name, day)) return;
        await photos?.done();
        const id = await saveDate(before, { name: name.value.trim(), day: day.value, place: place.value.trim(), first: notes.first.value.trim(), second: notes.second.value.trim() });
        year = day.value.slice(0, 4);
        render();
        for (const photo of photos?.ready ?? []) upload(id, day.value, photo);
        openDate(id);
        sheet().scrollTop = 0;
        if (!before && !photos?.ready.length) toast('Saved');
      },
    },
    field('What you did', name),
    h('div', { class: 'two' }, field('Day', day), field('Where', place)),
    photos?.el,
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

/* ---------- The year ---------- */
/** The year on screen. */
let year = today().slice(0, 4);
const monthName = (month: string, length: 'long' | 'short' = 'long') => nice(`${month}-01`, { month: length });
const inMonth = (month: string) => state.dates.filter((o) => o.day.startsWith(month));

/** Pieces are kept until they change, so photos don't load again each time Notion sends the list. */
const kept = new Map<string, { as: string; el: HTMLElement }>();
function keep(key: string, as: string, make: () => HTMLElement) {
  const known = kept.get(key);
  if (known?.as === as) return known.el;
  const el = make();
  kept.set(key, { as, el });
  return el;
}

/** One month of the year. It shows its latest photo, and a tap goes to its dates. */
function tile(month: string) {
  const dates = inMonth(month);
  const o = dates.find((d) => d.photos.length);
  const now = month === today().slice(0, 7);
  return keep(month, JSON.stringify([dates.length, o?.id, o && pathOf(o.photos[0]!.url), now]), () => {
    const face = [o && picture(o, o.photos[0]!, ''), h('span', null, monthName(month, 'short')), dates.length > 1 && h('small', null, dates.length)];
    const look = `${dates.length ? 'has' : ''} ${o ? 'photo' : ''} ${now ? 'now' : ''}`;
    return h(
      'li',
      null,
      dates.length
        ? h('button', { type: 'button', class: look, 'aria-label': `${monthName(month)}: ${plural(dates.length, 'date')}`, onclick: () => goTo(month) }, face)
        : h('div', { class: look }, face),
    );
  });
}
function goTo(month: string) {
  const heading = byId(`m-${month}`);
  heading.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  heading.focus({ preventScroll: true });
}

function card(o: Outing) {
  return keep(o.id, sameAs(o) + state.labels.first + state.labels.second, () => {
    const months = monthsOn(o.day);
    const photos = o.photos.length;
    return h(
      'li',
      { class: 'outing' },
      h('time', { datetime: o.day, 'aria-label': whole(o.day) }, h('span', null, nice(o.day, { weekday: 'short' })), h('b', null, nice(o.day, { day: 'numeric' }))),
      h(
        'article',
        { class: 'card' },
        photos > 0 && h('div', { class: 'shot' }, picture(o, o.photos[0]!, ''), photos > 1 && h('span', { class: 'count' }, plural(photos, 'photo'))),
        h('h3', null, h('button', { type: 'button', onclick: () => (openDate(o.id), (sheet().scrollTop = 0)) }, o.name || 'Untitled date')),
        months && h('p', { class: 'milestone' }, months),
        WHO.filter((who) => state.labels[who] && o[who]).map((who) => h('p', { class: `said ${who}` }, h('span', { class: 'unseen' }, `${state.labels[who]}: `), o[who])),
      ),
    );
  });
}

function render() {
  const thisYear = today().slice(0, 4);
  const years = [...new Set([...state.dates.map((o) => o.day.slice(0, 4)), thisYear, year])].filter(Boolean).sort();
  const months = Array.from({ length: 12 }, (_, m) => `${year}-${String(m + 1).padStart(2, '0')}`);
  const count = state.dates.filter((o) => o.day.startsWith(year)).length;
  const together = since && year === thisYear && togetherFor(monthsBetween(since, today()));
  const noDay = state.dates.filter((o) => !o.day).length;
  root.replaceChildren(
    h(
      'header',
      null,
      h('div', null, h('h1', null, year), h('button', { type: 'button', class: 'new', 'aria-label': 'Add a date', onclick: () => edit(null) }, icon('plus'))),
      h('p', { class: 'soft' }, [count > 0 && plural(count, 'date'), together].filter(Boolean).join(' · ')),
    ),
    ...(years.length > 1
      ? [h('nav', { 'aria-label': 'Years' }, years.map((y) => h('button', { type: 'button', 'aria-current': y === year && 'true', onclick: () => ((year = y), render()) }, y)))]
      : []),
    ...(state.error ? [h('p', { class: 'bad', role: 'alert' }, state.error)] : []),
    ...(state.loaded
      ? [
          !count && year === thisYear
            ? h('div', { class: 'empty' }, h('p', { class: 'lead' }, 'Your year starts here. Each month fills in as you add your dates.'), h('button', { type: 'button', class: 'pill strong', onclick: () => edit(null) }, 'Add your first date'))
            : '',
          h('ol', { class: 'year', 'aria-label': `Months of ${year}` }, months.map(tile)),
          ...months.toReversed().flatMap((month) => {
            const dates = inMonth(month);
            return dates.length ? [h('section', { 'aria-labelledby': `m-${month}` }, h('h2', { id: `m-${month}`, tabindex: '-1' }, monthName(month)), h('ol', null, dates.map(card)))] : [];
          }),
        ]
      : state.error
        ? []
        : [h('p', { class: 'soft' }, 'Opening your dates…')]),
    ...(noDay ? [h('p', { class: 'soft small' }, `${plural(noDay, 'date')} in Notion ${noDay === 1 ? 'needs' : 'need'} a day before showing here.`)] : []),
    ...(state.partial ? [h('p', { class: 'soft small' }, 'Older dates are in Notion. Only the newest 999 show here.')] : []),
  );
}

export function start(el: HTMLElement, sinceDay = '') {
  root = el;
  since = sinceDay;
  sheet().addEventListener('close', () => (open.detail = null));
  const refresh = () => {
    render();
    const o = open.detail && state.dates.find((d) => d.id === open.detail);
    // New photos appear in the open date as soon as they arrive.
    if (o && sheet().open && !viewer().open && lookOf(o) !== shown) openDate(o.id);
  };
  watch(refresh);
  onUploads(refresh, (w) => {
    if (open.detail !== w.id) toast("A photo didn't save", 'See it', () => openDate(w.id));
  });
  render();
}
