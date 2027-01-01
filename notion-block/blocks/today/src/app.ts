import { AREAS, calc, isHabit, isMoney, show, type Entry, type Resolution } from './calc';
import { entriesOf, logEntry, removeEntry, state, watch } from './data';
import { add, monday, nice, today } from './dates';
import { h, tick } from './dom';

let root: HTMLElement;
const byId = (id: string) => document.getElementById(id)!;
const sheet = () => byId('sheet') as HTMLDialogElement;

/* ---------- Messages ---------- */
let timer: ReturnType<typeof setTimeout>;
function toast(message: string, label?: string, act?: () => void) {
  const el = byId('toast');
  clearTimeout(timer);
  const clear = () => {
    el.replaceChildren();
    el.hidePopover();
  };
  el.replaceChildren(
    h('span', null, message),
    ...(label && act ? [h('button', { type: 'button', onclick: () => (clear(), act()) }, label)] : []),
  );
  // Shown again each time, so it sits above an open sheet.
  el.hidePopover();
  el.showPopover();
  timer = setTimeout(clear, 7000);
}
const say = (error: unknown) => toast(error instanceof Error ? error.message : "That didn't save. Try again.");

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
    say(error);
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
    say(error);
  }
}

/* ---------- The amount sheet ---------- */
function askAmount(r: Resolution) {
  const recent = [...new Set(entriesOf(r.id).map((e) => e.amount).filter((n): n is number => !!n && n > 0))].slice(0, 3);
  const amount = h('input', { id: 'amount', type: 'number', inputmode: 'decimal', step: 'any', min: '0.01', required: true });
  const day = h('input', { id: 'day', type: 'date', required: true, min: r.start, max: today(), value: today() });
  const close = () => sheet().close();
  // Notion blocks form submission, so Save and the Enter key both come through here.
  const save = () => {
    if (!amount.reportValidity() || !day.reportValidity()) return;
    close();
    void log(r, Number(amount.value), day.value);
  };
  const enter = (e: KeyboardEvent) => e.key === 'Enter' && save();
  amount.addEventListener('keydown', enter);
  sheet().replaceChildren(
    h(
      'div',
      null,
      h('h2', { id: 'sheet-title' }, `Add to ${r.name}`),
      h('label', null, `Amount${r.unit ? ` (${r.unit})` : ''}`, amount),
      recent.length > 0 &&
        h('div', { class: 'acts' }, recent.map((n) => h('button', { type: 'button', onclick: () => (amount.value = String(n)) }, show(r, n)))),
      h('label', null, 'Day', day),
      h('div', { class: 'acts' }, h('button', { type: 'button', class: 'main', onclick: save }, 'Save'), h('button', { type: 'button', onclick: close }, 'Cancel')),
    ),
  );
  sheet().setAttribute('aria-labelledby', 'sheet-title');
  sheet().showModal();
  amount.focus();
}

/* ---------- Today ---------- */
function band(r: Resolution) {
  const c = calc(r, entriesOf(r.id), today());
  const habit = isHabit(r);
  const money = isMoney(r);
  const done = habit && c.loggedToday;
  const press = () => (habit ? log(r, null) : money ? askAmount(r) : log(r, 1));
  const label = done ? `${r.name}: done today` : habit ? `${r.name}: log today` : money ? `${r.name}: add an amount` : `${r.name}: add 1`;
  const count = habit
    ? `${c.week} of ${c.goal} ${c.goal === 1 ? 'day' : 'days'}`
    : `${show({ ...r, unit: money ? r.unit : '' }, c.soFar)} of ${show(r, r.target)}`;
  return h(
    'section',
    { class: `band ${AREAS.includes(r.area) ? r.area : 'Other'}` },
    habit
      ? h('div', { class: 'fill seg' }, Array.from({ length: c.goal }, (_, i) => h('i', { class: i < c.week && 'on' })))
      : h('div', { class: 'fill' }, h('b', { style: `width:${c.percent}%` })),
    !habit && c.open && c.pace >= 2 && h('div', { class: `pace ${c.pace > 70 ? 'end' : ''}`, style: `left:${c.pace}%` }, h('span', null, 'On pace')),
    h(
      'div',
      { class: 'txt' },
      h('h2', null, r.name),
      h('p', { class: 'st' }, c.status),
      h('p', null, count),
      state.partial.has(r.id) && h('p', null, 'Some older entries are missing from this count.'),
    ),
    c.open &&
      (done
        ? h('div', { class: 'log done', role: 'img', 'aria-label': label }, tick())
        : h('button', { type: 'button', class: 'log', 'aria-label': label, 'aria-disabled': busy.has(r.id) && 'true', onclick: press }, habit ? 'Log' : money ? `+${r.unit}` : '+1')),
  );
}

function render() {
  const now = today();
  const mon = monday(now);
  const focus = state.reviews.find((v) => v.focus && v.date >= add(mon, -7) && v.date < add(mon, 7))?.focus;
  const focused = (document.activeElement as HTMLElement | null)?.getAttribute('aria-label');
  root.replaceChildren(
    h('header', null, h('h1', null, nice(now, { weekday: 'short', month: 'short', day: 'numeric' })), focus && h('p', null, h('b', null, 'Focus: '), focus)),
    ...[
      state.error && h('p', { class: 'note', role: 'alert' }, state.error),
      !state.loaded && !state.error && h('p', { class: 'page soft' }, 'Opening your tracker…'),
      state.loaded && !state.resolutions.length && h('p', { class: 'page' }, 'No resolutions yet. Add one to your Resolutions database with a type, a target and dates.'),
      state.loaded && h('main', { class: 'bands' }, state.resolutions.map(band)),
    ].filter((el): el is HTMLParagraphElement => !!el),
  );
  // Redrawing replaces the button that was just pressed, so put the focus back.
  if (focused) root.querySelector<HTMLElement>(`[aria-label="${CSS.escape(focused)}"]`)?.focus();
}

export function start(el: HTMLElement) {
  root = el;
  sheet().addEventListener('click', (e) => e.target === sheet() && sheet().close());
  render();
  watch(render);
  let shown = today();
  const roll = () => {
    if (today() !== shown) {
      shown = today();
      render();
    }
  };
  setInterval(roll, 30_000);
  document.addEventListener('visibilitychange', roll);
}
