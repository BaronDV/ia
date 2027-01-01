import { calc, isHabit, isMoney, kept, reviewWeek, show, summary, weekResult, worth, type Entry, type Resolution } from './calc';
import { entriesOf, logEntry, removeEntry, reviewOf, saveReview, state, watch } from './data';
import { add, diff, monday, nice, today } from './dates';
import { h, icon } from './dom';
import { goalSheet } from './goal';
import { openPlan, planScreen, savePending } from './plan';
import { togetherBox } from './together';
import { close, describe, field, message, open, openSheet, sheet, toast, tone, valid } from './ui';

type Tab = 'today' | 'review' | 'goals' | 'plan';
let root: HTMLElement;
let tab: Tab = 'today';

/* ---------- Logging ---------- */
/** A second tap while the first is still saving does nothing. */
const busy = new Set<string>();

async function log(r: Resolution, amount: number | null, day = today()) {
  if (busy.has(r.id)) return;
  busy.add(r.id);
  try {
    const entry = await logEntry(r, amount, day);
    const what = amount === null ? 'logged' : `+${show(r, amount)}`;
    toast(`${r.name}: ${what}${day === today() ? '' : ` for ${nice(day)}`}`, 'Undo', () => void undo(r, entry));
  } catch (error) {
    toast(message(error));
  } finally {
    busy.delete(r.id);
    render();
  }
}
async function undo(r: Resolution, entry: Entry) {
  try {
    await removeEntry(r, entry);
    toast('Removed');
  } catch (error) {
    toast(message(error));
  }
}

/* ---------- Sheets ---------- */
function logSheet(r: Resolution, day = today()) {
  const habit = isHabit(r);
  const recent = habit ? [] : [...new Set(entriesOf(r.id).map((e) => e.amount).filter((n): n is number => !!n && n > 0))].slice(0, 3);
  const amount = h('input', { id: 'amount', class: 'big', type: 'number', inputmode: 'decimal', step: 'any', min: '0.01', required: !habit, placeholder: '0' });
  const date = h('input', { id: 'day', type: 'date', required: true, min: r.start, max: today(), value: day });
  // Notion blocks form submission, so Save and the Enter key both press this button.
  const save = openSheet(
    habit ? `${r.name}: another day` : `Add to ${r.name}`,
    {
      label: 'Save',
      run() {
        if (!(habit || valid(amount)) || !valid(date)) return;
        close();
        void log(r, habit ? null : Number(amount.value), date.value);
      },
    },
    !habit && field(r.unit ? `Amount (${r.unit})` : 'Amount', amount),
    recent.length > 0 && h('div', { class: 'chips' }, recent.map((n) => h('button', { type: 'button', onclick: () => (amount.value = String(n)) }, show(r, n)))),
    field('Day', date),
  );
  amount.addEventListener('keydown', (e) => e.key === 'Enter' && save?.click());
  (habit ? date : amount).focus();
}

let sure: string | null = null;
function detailSheet(r: Resolution) {
  const now = today();
  const entries = [...entriesOf(r.id)].sort((a, b) => b.day.localeCompare(a.day));
  const habit = isHabit(r);
  const c = calc(r, entries, now);
  const remove = async (e: Entry) => {
    if (sure !== e.id) {
      sure = e.id;
      return detailSheet(r);
    }
    sure = null;
    await undo(r, e);
  };
  openSheet(
    r.name,
    { label: 'Edit', run: () => goalSheet(r) },
    h('p', { class: 'soft' }, [c.status, habit && kept(r, entries, now)].filter(Boolean).join('. ')),
    r.why ? h('p', { class: 'why' }, r.why) : h('button', { type: 'button', class: 'quiet', onclick: () => goalSheet(r) }, 'Add your reason for doing this'),
    c.open &&
      h('button', { type: 'button', class: 'pill', onclick: () => logSheet(r, habit && c.loggedToday && r.start < now ? add(now, -1) : now) }, habit ? 'Log another day' : 'Add an amount'),
    yearDots([r], tone(r)),
    h('h3', null, 'Entries'),
    entries.length
      ? h(
          'ul',
          null,
          entries.slice(0, 60).map((e) =>
            h(
              'li',
              null,
              h('span', null, nice(e.day, { weekday: 'short', month: 'short', day: 'numeric' })),
              !habit && h('span', { class: 'soft' }, show(r, worth(r, e))),
              h('button', { type: 'button', class: sure === e.id ? 'bad' : 'soft', onclick: () => void remove(e) }, sure === e.id ? 'Tap again to remove' : 'Remove'),
            ),
          ),
        )
      : h('p', { class: 'soft' }, 'Nothing logged yet.'),
  );
  open.detail = r.id;
}

/* ---------- Pictures ---------- */
/** This week as seven dots, Monday first. */
function weekDots(r: Resolution, entries: Entry[], now: string, text: string) {
  const mon = monday(now);
  const logged = new Set(entries.filter((e) => e.day >= r.start && e.day <= now).map((e) => e.day));
  return h(
    'div',
    { class: 'week', role: 'img', 'aria-label': text },
    Array.from({ length: 7 }, (_, i) => {
      const day = add(mon, i);
      return h('span', { class: [logged.has(day) && 'on', day === now && 'now', (day < r.start || day > r.end) && 'off'].filter(Boolean).join(' ') }, h('i', null), nice(day, { weekday: 'narrow' }));
    }),
  );
}
/** Where a bar last stood, so it grows from there. */
const stood = new Map<string, number>();
function bar(r: Resolution, percent: number, pace: number, text: string) {
  const from = stood.get(r.id) ?? percent;
  stood.set(r.id, percent);
  return h('div', { class: 'line', role: 'img', 'aria-label': text }, h('b', { style: `width:${percent}%;--from:${from}%` }), pace > 0 && pace < 100 && h('i', { style: `left:${pace}%` }));
}
/** Every day of the year as a dot, a row for each month. */
function yearDots(list: Resolution[], className = '') {
  const now = today();
  const year = now.slice(0, 4);
  const count = new Map<string, number>();
  for (const r of list) {
    for (const day of new Set(entriesOf(r.id).map((e) => e.day))) {
      if (day.startsWith(year) && day >= r.start && day <= now) count.set(day, (count.get(day) ?? 0) + 1);
    }
  }
  const text = `${count.size} ${count.size === 1 ? 'day' : 'days'} logged`;
  const months = Array.from({ length: 12 }, (_, m) => `${year}-${String(m + 1).padStart(2, '0')}-01`);
  return h(
    'div',
    { class: `year ${className}` },
    h('div', { class: 'head' }, h('h3', null, year), h('p', { class: 'soft' }, text)),
    h(
      'div',
      { class: 'dots', role: 'img', 'aria-label': `${year}: ${text}` },
      months.flatMap((first, m) => [
        h('span', null, nice(first, { month: 'narrow' })),
        ...Array.from({ length: 31 }, (_, d) => {
          const day = add(first, d);
          if (Number(day.slice(5, 7)) !== m + 1) return h('i', { class: 'none' });
          const n = count.get(day) ?? 0;
          return h('i', { class: [n && 'on', n && list.length > 1 && `n${Math.min(3, n)}`, day === now && 'now', day < now && 'past'].filter(Boolean).join(' ') });
        }),
      ]),
    ),
  );
}

/* ---------- Today ---------- */
function row(r: Resolution) {
  const now = today();
  const entries = entriesOf(r.id);
  const c = calc(r, entries, now);
  const habit = isHabit(r);
  const done = habit && c.loggedToday;
  const count = habit ? `${c.week} of ${c.goal} ${c.goal === 1 ? 'day' : 'days'} this week` : `${show({ ...r, unit: isMoney(r) ? r.unit : '' }, c.soFar)} of ${show(r, r.target)}`;
  const press = () => (habit ? log(r, null) : isMoney(r) ? logSheet(r) : log(r, 1));
  return h(
    'section',
    { class: `row ${tone(r)}` },
    h('h2', null, h('button', { type: 'button', onclick: () => detailSheet(r) }, r.name)),
    h('p', { class: 'soft' }, c.status),
    c.open &&
      (done
        ? h('div', { class: 'log done', role: 'img', 'aria-label': `${r.name}: done today` }, icon('tick'))
        : h('button', { type: 'button', class: 'log', 'aria-label': `${r.name}: ${habit ? 'log today' : isMoney(r) ? 'add an amount' : 'add 1'}`, onclick: press }, icon('plus'))),
    h('div', { class: 'pic' }, habit ? weekDots(r, entries, now, count) : [bar(r, c.percent, c.open ? c.pace : 0, `${Math.floor(c.percent)}% done`), h('p', { class: 'small soft' }, count)]),
    c.slipping && r.why && h('p', { class: 'why' }, r.why),
    state.partial.has(r.id) && h('p', { class: 'small soft' }, 'Some older entries are missing from this count.'),
  );
}
const plan = () => {
  openPlan();
  go('plan');
};
/** Stays at the top of Today until the year is planned. */
function invite() {
  if (!state.planOn || state.plan?.done) return null;
  return h('button', { type: 'button', class: 'invite', onclick: plan }, h('span', null, `${state.plan ? 'Finish planning' : 'Plan'} your ${today().slice(0, 4)}`), h('span', { class: 'soft' }, state.plan ? 'Carry on where you stopped' : 'A few questions about the year ahead'));
}
function todayScreen() {
  const now = today();
  const mon = monday(now);
  const focus = state.reviews.find((v) => v.focus && v.date >= add(mon, -7) && v.date < add(mon, 7))?.focus;
  return [
    h('header', null, h('h1', null, nice(now, { weekday: 'long' })), h('p', { class: 'soft' }, nice(now, { month: 'long', day: 'numeric' })), focus && h('p', { class: 'focus' }, focus)),
    invite(),
    ...(state.resolutions.length
      ? [h('div', { class: 'rows' }, state.resolutions.map(row)), yearDots(state.resolutions)]
      : [h('p', { class: 'soft' }, 'No resolutions yet.'), h('button', { type: 'button', class: 'pill', onclick: () => goalSheet(null) }, 'Add your first')]),
  ];
}

/* ---------- Weekly review ---------- */
/** The form stays as it is while someone is typing, whatever arrives from Notion. */
let form: { mon: string; id: string | null; typed: boolean; el: HTMLElement; results: HTMLElement; refresh: () => void } | null = null;

function reviewScreen() {
  const now = today();
  const mon = reviewWeek(state.resolutions, now);
  const saved = reviewOf(mon);
  if (form?.mon === mon && (form.typed || form.id === (saved?.id ?? null))) {
    form.refresh();
    return [form.el];
  }
  const area = (id: string, rows: number, value = '') => {
    const el = h('textarea', { id, rows });
    el.value = value;
    el.addEventListener('input', () => {
      if (form) form.typed = true;
      refresh();
    });
    return el;
  };
  const well = area('well', 2, saved?.well);
  const blocked = area('blocked', 2, saved?.blocked);
  const focus = area('focus', 2, saved?.focus);
  const results = h('ul', null);
  const note = h('textarea', { id: 'note', rows: 5, readonly: true });
  const problem = h('p', { class: 'bad', role: 'alert' });
  function refresh() {
    const list = state.resolutions.filter((r) => r.start <= add(mon, 6) && r.end >= mon);
    results.replaceChildren(...list.map((r) => h('li', { class: tone(r) }, h('span', null, h('i', { class: 'mark' }), r.name), h('span', { class: 'soft' }, weekResult(r, entriesOf(r.id), mon, now)))));
    note.value = summary(list, entriesOf, mon, now, focus.value);
    note.rows = Math.min(12, note.value.split('\n').length + 1);
  }
  const save = h('button', { type: 'button', class: 'pill strong' }, saved ? 'Save changes' : 'Save review');
  save.addEventListener('click', async () => {
    save.disabled = true;
    problem.textContent = '';
    try {
      // Read at the moment of saving: a second save must change the same review.
      await saveReview(reviewOf(mon)?.id ?? null, mon, { well: well.value.trim(), blocked: blocked.value.trim(), focus: focus.value.trim() });
      if (form) Object.assign(form, { typed: false, id: reviewOf(mon)?.id ?? null });
      save.textContent = 'Save changes';
      toast('Review saved');
    } catch (error) {
      problem.textContent = message(error);
    } finally {
      save.disabled = false;
    }
  });
  const copy = h('button', { type: 'button', class: 'pill' }, 'Copy for a friend');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(note.value);
      toast('Copied');
    } catch {
      note.focus();
      note.select();
      toast('Press and hold the text to copy it');
    }
  });
  const el = h(
    'div',
    { class: 'stack' },
    h('header', null, h('h1', null, 'Your week'), h('p', { class: 'soft' }, `${nice(mon)} to ${nice(add(mon, 6))}`)),
    results,
    field('What went well?', well),
    field('What got in the way?', blocked),
    field('One focus for next week', focus, 'This shows at the top of Today.'),
    problem,
    h('div', null, save),
    field('To send to a friend', note, 'Savings show as a percentage, never an amount.'),
    h('div', null, copy),
  );
  form = { mon, id: saved?.id ?? null, typed: false, el, results, refresh };
  refresh();
  return [el];
}

/* ---------- Goals ---------- */
function goalsScreen() {
  return [
    h('header', null, h('h1', null, 'Resolutions'), h('p', { class: 'soft' }, `${diff(`${today().slice(0, 4)}-12-31`, today())} days left this year`)),
    h(
      'div',
      { class: 'rows' },
      state.goals.map((r) =>
        h(
          'section',
          { class: `row goal ${tone(r)}` },
          h('h2', null, h('button', { type: 'button', onclick: () => goalSheet(r), 'aria-label': `Edit ${r.name}` }, h('i', { class: 'mark' }), r.name)),
          h('p', { class: 'soft' }, describe(r)),
          h('p', { class: r.why ? 'why' : 'quiet' }, r.why || 'Add your reason'),
        ),
      ),
    ),
    h('div', null, h('button', { type: 'button', class: 'pill', onclick: () => goalSheet(null) }, 'New resolution')),
    state.togetherOn && h('section', { class: 'stack' }, h('h2', null, 'Together'), togetherBox().el),
    state.planOn && h('button', { type: 'button', class: 'invite', onclick: plan }, h('span', null, `Your plan for ${today().slice(0, 4)}`), h('span', { class: 'soft' }, state.plan?.done ? state.plan.word || 'See your answers' : 'Not finished')),
  ];
}

/* ---------- The page ---------- */
let greeted = false;
function render() {
  const focused = document.activeElement as HTMLElement | null;
  const label = focused?.getAttribute('aria-label');
  // Someone new needs to know whether there is a plan yet. Everyone else can start straight away.
  const loaded = state.loaded && (state.planReady || state.goals.length > 0);
  if (loaded && !greeted) {
    greeted = true;
    if (!state.goals.length && state.planOn && !state.plan?.done) {
      openPlan();
      tab = 'plan';
    }
  }
  const ready = loaded && (tab !== 'review' || state.reviewsLoaded);
  const detail = open.detail && state.resolutions.find((r) => r.id === open.detail);
  if (detail && sheet().open) detailSheet(detail);
  if (tab === 'plan' && ready) {
    const { el } = planScreen(() => go('today'), render);
    if (!el.isConnected) root.replaceChildren(h('main', null, el));
    return;
  }
  // While someone is typing, only the parts around them change.
  if (ready && root.contains(focused) && focused?.matches('input, textarea, select')) {
    if (tab === 'review') form?.refresh();
    else togetherBox();
    return;
  }
  const tabs: [Tab, string][] = [['today', 'Today'], ['review', 'Review'], ['goals', 'Goals']];
  const screens = { today: todayScreen, review: reviewScreen, goals: goalsScreen, plan: () => [] };
  root.replaceChildren(
    h('nav', { 'aria-label': 'Screens' }, tabs.map(([id, name]) => h('button', { type: 'button', 'aria-current': id === tab && 'page', onclick: () => go(id) }, name))),
    h(
      'main',
      { class: 'stack' },
      state.error && h('p', { class: 'bad', role: 'alert' }, state.error),
      !ready && !state.error && h('p', { class: 'soft' }, 'Opening your tracker…'),
      ready && screens[tab](),
    ),
  );
  // Redrawing replaces the button that was just pressed, so put the focus back.
  if (label) root.querySelector<HTMLElement>(`[aria-label="${CSS.escape(label)}"]`)?.focus({ preventScroll: true });
}
function go(to: Tab) {
  (document.activeElement as HTMLElement | null)?.blur();
  tab = to;
  render();
  window.scrollTo(0, 0);
  root.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true });
}

export function start(el: HTMLElement) {
  root = el;
  sheet().addEventListener('close', () => {
    open.detail = sure = null;
  });
  render();
  watch(render);
  let shown = today();
  const roll = () => {
    if (today() === shown) return;
    shown = today();
    render();
  };
  setInterval(roll, 30_000);
  document.addEventListener('visibilitychange', () => {
    roll();
    if (document.hidden) void savePending().catch(console.error);
  });
}
