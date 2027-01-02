/** Trips: when, how much, and everything to sort out before you go. Both of you share them. */
import { nice, today } from '../../today/src/dates';
import { h } from '../../today/src/dom';
import { choice, close, field, openSheet, removeButton, toast, valid } from '../../today/src/ui';
import { amountBox } from '../../money/src/add';
import { money } from '../../money/src/sums';
import { addItem, addTrip, bringItemBack, changeItem, changeTrip, goals, items, removeItem, savingNames, trips, who, world } from './data';
import { countsOf, progress, type Trip } from './goals';
import { BOTH, CHECKLISTS, ahead, checklist, countdown, itemsOf, ready, starts, whenIs, type Item } from './plans';
import { dayChips, quietly, sunday, tickMark, whenDue } from './steps';

const pesos = (n: number) => money(Math.round(n * 100));
const people = (): [string, string][] => [[who.me || 'Me', 'Me'], [who.other || 'The other one', who.other || 'The other one'], [BOTH, 'Both of us']];
const centavos = (n: number) => (n ? Math.round(n * 100) : null);

/** A new trip, or changes to one. A month is enough to start with. */
export function tripSheet(trip: Trip | null, open: (id: string) => void = () => {}) {
  const name = h('input', { id: 'trip', maxlength: 80, required: true, autocomplete: 'off', placeholder: 'The sea, the mountains', value: trip?.name });
  const year = Number(today().slice(0, 4));
  const months = Array.from({ length: 24 }, (_, i) => `${year + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`).filter((m) => m.slice(0, 7) >= today().slice(0, 7) || m === trip?.month);
  const month = h('select', { id: 'month' }, h('option', { value: '' }, 'Not sure yet'), months.map((m) => h('option', { value: m, selected: m === trip?.month }, nice(m, { month: 'long', ...(Number(m.slice(0, 4)) !== year && { year: 'numeric' }) }))));
  const from = h('input', { id: 'from', type: 'date', value: trip?.from || null });
  const until = h('input', { id: 'until', type: 'date', value: trip?.until || null });
  const budget = amountBox('budget', 'Budget for both of you (optional)', centavos(trip?.budget ?? 0), false);
  from.addEventListener('change', () => {
    until.min = from.value;
    if (from.value) month.value = `${from.value.slice(0, 7)}-01`;
  });
  openSheet(
    trip ? 'Change this trip' : 'Plan a trip',
    {
      label: 'Save',
      run() {
        name.value = name.value.trim();
        budget.check(true);
        until.setCustomValidity(until.value && from.value && until.value < from.value ? 'Choose a day after the first one.' : '');
        if (!valid(name, until, budget.input)) return;
        close();
        const values = { name: name.value, month: from.value ? `${from.value.slice(0, 7)}-01` : month.value, from: from.value, until: from.value ? until.value : '', budget: (budget.value ?? 0) / 100 };
        if (trip) return quietly(changeTrip(trip, values));
        const made = addTrip(values);
        quietly(made.then(open));
      },
    },
    field('Where to?', name),
    h('div', { class: 'pick' }, field('Which month?', month)),
    h('div', { class: 'two' }, field('First day (optional)', from), field('Last day', until)),
    budget.el,
  );
  if (!trip) name.focus({ preventScroll: true });
}

function itemSheet(trip: Trip, item: Item | null) {
  const name = h('input', { id: 'item', maxlength: 160, required: true, autocomplete: 'off', value: item?.name });
  const whose = choice('Who does it?', 'whose', people(), item?.who || BOTH);
  const day = dayChips(item ? item.due : sunday());
  const cost = amountBox('cost', 'What does it cost? (optional)', centavos(item?.cost ?? 0), false);
  const act = openSheet(
    item ? 'Change this' : `For ${trip.name}`,
    {
      label: 'Save',
      run() {
        name.value = name.value.trim();
        cost.check(true);
        if (!valid(name, cost.input)) return;
        close();
        const values = { name: name.value, who: whose.value, due: day.pick.due, cost: (cost.value ?? 0) / 100 };
        quietly(item ? changeItem(item, values) : addItem({ ...values, trip: trip.id }));
      },
    },
    field('What needs to happen?', name),
    whose.el,
    h('div', { class: 'field' }, h('p', { class: 'small soft' }, 'By when?'), day.el),
    cost.el,
    item &&
      h('div', null, removeButton('Remove this', 'Tap again to remove it', async () => {
        close();
        toast('Removed', 'Undo', () => quietly(bringItemBack(item.id)));
        await removeItem(item.id);
      })),
  );
  name.addEventListener('keydown', (e) => e.key === 'Enter' && act?.click());
  if (!item) name.focus({ preventScroll: true });
}
/** One thing on a checklist, here or under This week. */
export function itemRow(item: Item, trip: Trip, small: string[]) {
  return h(
    'li',
    { class: `task${item.done ? ' over' : ''}` },
    tickMark(item.id, item.name, item.done, () => quietly(changeItem(item, { done: !item.done }))),
    h('button', { type: 'button', class: 'name', 'aria-label': `Change ${item.name}`, onclick: () => itemSheet(trip, item) }, h('span', null, item.name), h('small', { class: 'soft' }, small.filter(Boolean).join(' · '))),
  );
}
const bar = (share: number, label: string) => h('div', { class: 'line', role: 'img', 'aria-label': label }, h('b', { style: `width:${Math.min(1, share) * 100}%` }));

/** What you save together, to hold a budget against. */
function savedTogether() {
  const w = world();
  const joint = goals().find((g) => countsOf(g, savingNames()).joint);
  return joint ? progress(joint, w).soFar : 0;
}
export function tripPage(trip: Trip, back: () => void) {
  const all = itemsOf(items(), trip.id);
  const r = ready(items(), trip.id);
  const saved = savedTogether();
  const own = (i: Item) => (i.who === BOTH || !i.who ? 'Both' : i.who);
  const went = () => {
    quietly(changeTrip(trip, { done: true }));
    back();
    toast(`${trip.name}: done`, 'Undo', () => quietly(changeTrip({ ...trip, done: true }, { done: false })));
  };
  return h(
    'main',
    { class: 'trip' },
    h('div', { class: 'bar' }, h('button', { type: 'button', onclick: back }, 'Back'), h('button', { type: 'button', onclick: () => tripSheet(trip) }, 'Change')),
    h('header', null, h('h1', { class: trip.name.length > 18 && 'long' }, trip.name), h('p', { class: 'needs' }, [whenIs(trip), countdown(trip, today())].filter(Boolean).join(' · '))),
    h(
      'div',
      { class: 'sides' },
      h(
        'section',
        { class: 'block' },
        h('div', { class: 'head' }, h('h2', null, 'To sort out'), r.all > 0 && h('p', { class: 'soft' }, `${r.done} of ${r.all} ready`)),
        all.length
          ? h('ul', null, all.map((i) => itemRow(i, trip, [own(i), i.done ? '' : whenDue(i.due), i.cost ? pesos(i.cost) : ''])))
          : [
              h('p', { class: 'soft' }, starts(trip) ? 'Start with a list that knows what has to be done by when.' : 'Start with a list. With a month, it also says by when.'),
              h('div', { class: 'chips ideas' }, Object.keys(CHECKLISTS).map((kind) => h('button', { type: 'button', onclick: () => quietly(Promise.all(checklist(kind, trip, today()).map((one) => addItem({ ...one, trip: trip.id, who: BOTH })))) }, kind))),
            ],
        h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => itemSheet(trip, null) }, 'Add something')),
      ),
      h(
        'section',
        { class: 'block' },
        h('h2', null, 'Money'),
        trip.budget > 0
          ? h('div', { class: 'says' }, h('p', null, `${pesos(r.booked)} of ${pesos(trip.budget)}`), h('p', { class: 'soft' }, r.booked > trip.budget ? `${pesos(r.booked - trip.budget)} over your budget` : 'spent or booked so far'), bar(r.booked / trip.budget, `${pesos(r.booked)} of ${pesos(trip.budget)} booked`), r.planned > r.booked && h('p', { class: 'soft small' }, `${pesos(r.planned)} with everything on the list`))
          : h('p', { class: 'soft' }, r.booked ? `${pesos(r.booked)} spent or booked so far. Add a budget to see what’s left.` : 'No budget yet.'),
        saved > 0 && h('p', { class: 'quote' }, h('span', { class: 'small soft' }, 'Your joint savings'), h('span', null, pesos(saved))),
        h('div', null, h('button', { type: 'button', class: 'pill', onclick: went }, 'We went!')),
      ),
    ),
  );
}

/** The trips on the home page: the next one large, and the rest in a line. */
export function tripList(open: (id: string) => void) {
  const all = ahead(trips());
  const been = trips().filter((t) => t.kind === 'Trip' && t.done).length;
  return h(
    'section',
    { class: 'block' },
    h('div', { class: 'head' }, h('h2', null, 'Trips'), been > 0 && h('p', { class: 'soft' }, `${been} done`)),
    all.length > 0 &&
      h(
        'ul',
        null,
        all.map((t) => {
          const r = ready(items(), t.id);
          return h('li', null, h('button', { type: 'button', class: 'name', 'aria-label': `${t.name}, ${whenIs(t)}`, onclick: () => open(t.id) }, h('span', { class: 'of' }, h('span', null, t.name), h('span', { class: 'soft' }, whenIs(t))), h('small', { class: 'soft' }, [countdown(t, today()), r.all ? `${r.done} of ${r.all} ready` : starts(t) ? 'Needs a checklist' : 'Pick a month to start planning'].filter(Boolean).join(' · '))));
        }),
      ),
    h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => tripSheet(null, open) }, 'Plan a trip')),
  );
}
