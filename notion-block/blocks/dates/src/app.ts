import { togetherFor, monthsBetween } from '../../guide/src/months';
import { add, nice, today, ymd } from '../../today/src/dates';
import { h, icon } from '../../today/src/dom';
import { byId, close, field, message, open, openSheet, removeButton, sheet, toast, valid } from '../../today/src/ui';
import { archiveDate, freshPhotos, openInNotion, pathOf, sameAs, saveDate, state, watch, type Outing, type Photo } from './data';
import { arrive, mover } from './motion';
import { canUpload, onUploads, prepareAll, retry, upload, waitingFor, type Ready } from './uploads';

let root: HTMLElement;
let since = '';
const WHO = ['first', 'second'] as const;
type Who = (typeof WHO)[number];

/** How many months together start on this day, if it's the day a new one does. */
function monthsOn(day: string) {
  if (!since || day <= since) return 0;
  const months = monthsBetween(since, day);
  return months > monthsBetween(since, add(day, -1)) ? months : 0;
}
/** That number, large: 59 months together, or 5 years together. */
function milestone(months: number) {
  const [n, one] = months % 12 ? [months, 'month'] : [months / 12, 'year'];
  return h('p', { class: 'milestone' }, h('b', null, n), ` ${n === 1 ? one : `${one}s`} together`);
}
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const attempt = (run: Promise<unknown>) => void run.catch((error) => toast(message(error)));

/* ---------- Photos ---------- */
const HEIC = /\.hei[cf]$/i;
/** One photo. If its address has stopped working, it asks Notion for a new one, once. */
function picture(o: Outing, photo: Photo, alt: string) {
  const img = h('img', { src: photo.url, alt, loading: 'lazy', decoding: 'async', draggable: 'false' });
  let asked = false;
  img.addEventListener('error', async () => {
    const again = asked ? undefined : (await freshPhotos(o.id).catch(() => [])).find((p) => pathOf(p.url) === pathOf(photo.url));
    asked = true;
    if (again && again.url !== photo.url) img.src = photo.url = again.url;
    else img.replaceWith(h('span', { class: 'missing' }, HEIC.test(photo.name) || HEIC.test(pathOf(photo.url)) ? 'This is a HEIC photo. Add it here instead of in Notion.' : "This photo didn't load"));
  });
  return img;
}

const viewer = () => byId('viewer') as HTMLDialogElement;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Turns the photo on screen: with the arrow keys, or the arrows a large screen shows. */
function turnPhoto(by: number) {
  const strip = viewer().querySelector('.strip');
  strip?.scrollTo({ left: (Math.round(strip.scrollLeft / strip.clientWidth) + by) * strip.clientWidth, behavior: calm() ? 'auto' : 'smooth' });
}
/** Full screen, and you swipe from one to the next. */
function openViewer(o: Outing, start: number) {
  const total = o.photos.length;
  const arrow = (name: string, by: number) => h('button', { type: 'button', class: `arrow ${by < 0 ? 'back' : ''}`, 'aria-label': name, onclick: () => turnPhoto(by) }, icon('next'));
  const count = h('span', { role: 'status' }, `${start + 1} of ${total}`);
  const strip = h('div', { class: 'strip', tabindex: '0', role: 'group', 'aria-label': 'Swipe for more photos' }, o.photos.map((photo, i) => h('div', null, picture(o, photo, `${o.name}, photo ${i + 1} of ${total}`))));
  strip.addEventListener('scroll', () => {
    const at = Math.round(strip.scrollLeft / strip.clientWidth);
    viewer().dataset.at = at <= 0 ? 'first' : at >= total - 1 ? 'last' : '';
    const now = `${at + 1} of ${total}`;
    if (count.textContent !== now) count.textContent = now;
  });
  viewer().replaceChildren(h('div', { class: 'top' }, h('button', { type: 'button', onclick: () => viewer().close() }, 'Close'), total > 1 && count), strip, ...(total > 1 ? [arrow('Previous photo', -1), arrow('Next photo', 1)] : []));
  viewer().dataset.at = start <= 0 ? 'first' : start >= total - 1 ? 'last' : '';
  viewer().showModal();
  strip.scrollLeft = start * strip.clientWidth;
}

/* ---------- One date ---------- */
/** What the open date looked like when it was drawn. */
let shown = '';
const dealing = mover(1200);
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
      const unreadable = await prepareAll(files, each, () => toast(files.length === 1 ? 'Opening your photo…' : 'Opening your photos…'));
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
  if (open.detail !== id) dealing.start('deal');
  openSheet(
    o.name || 'Untitled date',
    { label: 'Edit', run: () => edit(o) },
    h('p', { class: 'soft' }, [o.day && whole(o.day), o.place].filter(Boolean).join(' · ')),
    months > 0 && milestone(months),
    o.photos.length + waitingFor(o.id).length > 0 &&
      h(
        'div',
        { class: 'photos', ...dealing.now },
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

function edit(before: Outing | null, focus?: Who, on = today()) {
  const name = h('input', { id: 'date-name', required: true, maxlength: 120, value: before?.name, placeholder: 'Pizza by the river', autocomplete: 'off' });
  const day = h('input', { id: 'date-day', type: 'date', required: true, value: before ? before.day : on });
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
        show(view, day.value.slice(0, 7));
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

/* ---------- The days and the year ---------- */
/** Which page is open: one month's days, or the year's months. */
let view: 'days' | 'year' = 'days';
/** The month on screen. The year on screen is the one it's in. */
let month = today().slice(0, 7);
const monthName = (of: string, length: 'long' | 'short' = 'long') => nice(`${of}-01`, { month: length });
const inMonth = (of: string) => state.dates.filter((o) => o.day.startsWith(of));
const monthsFrom = (of: string, n: number) => {
  const [y, m] = of.split('-').map(Number) as [number, number];
  return ymd(new Date(y, m - 1 + n, 1)).slice(0, 7);
};
const turning = mover(900);
function show(next: typeof view, of: string, top = false) {
  if (next !== view || of !== month) turning.start(next !== view ? 'open' : of > month ? 'next' : 'back');
  view = next;
  month = of;
  render();
  if (top) scrollTo(0, 0);
}

/** Pieces are kept until they change, so photos don't load again each time Notion sends the list. */
const kept = new Map<string, { as: string; el: HTMLElement }>();
function keep(key: string, as: string, make: () => HTMLElement) {
  const known = kept.get(key);
  if (known?.as === as) return known.el;
  const el = make();
  kept.set(key, { as, el });
  return el;
}

/** One month of the year. It shows its latest photo, and a tap opens its days. */
function monthTile(of: string) {
  const dates = inMonth(of);
  const o = dates.find((d) => d.photos.length);
  const now = of === today().slice(0, 7);
  return keep(of, JSON.stringify([dates.length, o?.id, o && pathOf(o.photos[0]!.url), now]), () =>
    h(
      'li',
      { style: `--n: ${Number(of.slice(5)) * 2}` },
      h(
        'button',
        { type: 'button', class: `${dates.length ? 'has' : ''} ${o ? 'photo' : ''} ${now ? 'now' : ''}`, 'aria-label': `${monthName(of)}: ${dates.length ? plural(dates.length, 'date') : 'no dates yet'}`, onclick: () => show('days', of, true) },
        o && picture(o, o.photos[0]!, ''),
        h('span', null, monthName(of, 'short')),
        dates.length > 1 && h('small', null, dates.length),
      ),
    ),
  );
}
/** One day of the month. A tap opens its date, goes to its dates if it has several, or starts a new one. */
function dayTile(day: string) {
  const dates = state.dates.filter((d) => d.day === day);
  const o = dates.find((d) => d.photos.length);
  const now = day === today();
  const months = monthsOn(day);
  const tap = () => {
    if (!dates.length) edit(null, undefined, day);
    else if (dates.length > 1) goTo(dates[0]!);
    else {
      openDate(dates[0]!.id);
      sheet().scrollTop = 0;
    }
  };
  return keep(day, JSON.stringify([dates.map((d) => [d.id, d.name]), o && pathOf(o.photos[0]!.url), now]), () =>
    h(
      'li',
      { style: `--n: ${Number(day.slice(8))}; ${day.endsWith('-01') ? `grid-column: ${((new Date(`${day}T00:00`).getDay() + 6) % 7) + 1}` : ''}` },
      h(
        'button',
        {
          type: 'button',
          class: `${dates.length ? 'has' : ''} ${o ? 'photo' : ''} ${now ? 'now' : ''}`,
          'data-stay': `day-${Number(day.slice(8))}`,
          'aria-label': [nice(day, { month: 'long', day: 'numeric' }), dates.length > 1 ? plural(dates.length, 'date') : dates[0] ? dates[0].name || 'Untitled date' : 'add a date'].join(': ') + (months ? `. ${togetherFor(months)}` : ''),
          onclick: tap,
        },
        o && picture(o, o.photos[0]!, ''),
        months > 0 && h('i', { class: 'us' }),
        h('span', null, Number(day.slice(8))),
        dates.length > 1 && h('small', null, dates.slice(0, 3).map(() => h('i'))),
        // Only shown where a tile has room for it.
        dates[0] && h('em', null, dates[0].name || 'Untitled date'),
      ),
    ),
  );
}
function goTo(o: Outing) {
  const button = root.querySelector<HTMLElement>(`[data-date="${o.id}"]`);
  button?.closest('li')!.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' });
  button?.focus({ preventScroll: true });
}

function card(o: Outing) {
  return keep(o.id, sameAs(o) + state.labels.first + state.labels.second, () => {
    const months = monthsOn(o.day);
    const photos = o.photos.length;
    const el = h(
      'li',
      { class: 'outing' },
      months > 0 && milestone(months),
      h('time', { datetime: o.day, 'aria-label': whole(o.day) }, h('span', null, nice(o.day, { weekday: 'short' })), h('b', null, nice(o.day, { day: 'numeric' }))),
      h(
        'article',
        { class: `card ${photos ? 'pic' : ''}` },
        photos > 0 && h('div', { class: 'shot' }, picture(o, o.photos[0]!, ''), photos > 1 && h('span', { class: 'count' }, plural(photos, 'photo'))),
        h('h3', null, h('button', { type: 'button', 'data-date': o.id, onclick: () => (openDate(o.id), (sheet().scrollTop = 0)) }, o.name || 'Untitled date')),
        WHO.filter((who) => state.labels[who] && o[who]).map((who) => h('p', { class: `said ${who}` }, h('span', { class: 'unseen' }, `${state.labels[who]}: `), o[who])),
      ),
    );
    arrive(el, o.id);
    return el;
  });
}

/** Whether the dates have come in for the first time. */
let opened = false;
const tab = (name: string, on: boolean, tap: () => void) => h('button', { type: 'button', 'aria-current': on && 'true', 'data-stay': name, onclick: tap }, name);
const turn = (name: string, by: number) => h('button', { type: 'button', class: by < 0 ? 'back' : '', 'aria-label': name, 'data-stay': name, onclick: () => show('days', monthsFrom(month, by)) }, icon('next'));
/** The dates of one month, newest first. */
const listOf = (dates: Outing[]) => h('ol', { class: 'outings' }, dates.map(card));

function days() {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const all = Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const dates = inMonth(month);
  return {
    calendar: [
      h('div', { class: 'weekdays', 'aria-hidden': 'true' }, [...'MTWTFSS'].map((d) => h('span', null, d))),
      h('ol', { class: 'tiles days', ...turning.now, 'aria-label': `Days of ${monthName(month)} ${y}` }, all.map(dayTile)),
    ],
    list: [dates.length ? h('section', null, h('h2', { class: 'unseen' }, `Dates in ${monthName(month)}`), listOf(dates)) : h('p', { class: 'soft hint' }, 'Choose a day to add a date.')],
  };
}
function months(year: string) {
  const all = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  return {
    calendar: [h('ol', { class: 'tiles year', ...turning.now, 'aria-label': `Months of ${year}` }, all.map(monthTile))],
    list: all.toReversed().flatMap((of) => {
      const dates = inMonth(of);
      return dates.length ? [h('section', { 'aria-labelledby': `m-${of}` }, h('h2', { id: `m-${of}` }, monthName(of)), listOf(dates))] : [];
    }),
  };
}

function render() {
  const now = today();
  const thisYear = now.slice(0, 4);
  const year = month.slice(0, 4);
  const inDays = view === 'days';
  const years = [...new Set([...state.dates.map((o) => o.day.slice(0, 4)), thisYear, year])].filter(Boolean).sort();
  const count = inMonth(inDays ? month : year).length;
  const together = since && (inDays ? month === now.slice(0, 7) : year === thisYear) && togetherFor(monthsBetween(since, now));
  const noDay = state.dates.filter((o) => !o.day).length;
  if (state.loaded && !opened) {
    opened = true;
    turning.start('open');
  }
  // Someone using a keyboard stays on the button they pressed.
  const stay = (document.activeElement as HTMLElement | null)?.dataset.stay;
  const { calendar, list } = state.loaded ? (inDays ? days() : months(year)) : { calendar: [], list: [] };
  // One under the other on a phone. A large screen has room for the dates next to their calendar.
  root.replaceChildren(
    h(
      'div',
      { class: 'pane' },
      h(
        'header',
        null,
        h('h1', turning.now, inDays ? monthName(month) : year),
        h(
          'div',
          null,
          h('p', { class: 'soft' }, [inDays && year, count > 0 && plural(count, 'date'), together].filter(Boolean).join(' · ')),
          h('button', { type: 'button', class: 'new', 'aria-label': 'Add a date', onclick: () => edit(null) }, icon('plus')),
        ),
      ),
      h(
        'div',
        { class: 'views' },
        h('nav', { 'aria-label': 'View' }, tab('Days', inDays, () => show('days', inDays || year === thisYear ? now.slice(0, 7) : month)), tab('Year', !inDays, () => show('year', month))),
        inDays ? h('div', { class: 'turn' }, turn('Previous month', -1), turn('Next month', 1)) : years.length > 1 && h('nav', { 'aria-label': 'Years' }, years.map((y) => tab(y, y === year, () => show('year', y + month.slice(4))))),
      ),
      state.error && h('p', { class: 'bad', role: 'alert' }, state.error),
      !state.loaded && !state.error && h('p', { class: 'soft' }, 'Opening your dates…'),
      state.loaded &&
        !inMonth(year).length &&
        year === thisYear &&
        h('div', { class: 'empty' }, h('p', { class: 'lead' }, 'Your year starts here. Each day fills in as you add your dates.'), h('button', { type: 'button', class: 'pill strong', onclick: () => edit(null) }, 'Add your first date')),
      h('div', { class: 'calendar' }, calendar),
    ),
    h(
      'div',
      { class: 'list' },
      list,
      noDay > 0 && h('p', { class: 'soft small' }, `${plural(noDay, 'date')} in Notion ${noDay === 1 ? 'needs' : 'need'} a day before showing here.`),
      state.partial && h('p', { class: 'soft small' }, 'Older dates are in Notion. Only the newest 999 show here.'),
    ),
  );
  root.className = inDays ? 'in-days' : 'in-year';
  if (stay) root.querySelector<HTMLElement>(`[data-stay="${stay}"]`)?.focus({ preventScroll: true });
}

export function start(el: HTMLElement, sinceDay = '') {
  root = el;
  since = sinceDay;
  sheet().addEventListener('close', () => (open.detail = null));
  addEventListener('keydown', (e) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!by || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (viewer().open) turnPhoto(by);
    else if (!sheet().open && state.loaded && view === 'days') show('days', monthsFrom(month, by));
    else return;
    e.preventDefault();
  });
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
