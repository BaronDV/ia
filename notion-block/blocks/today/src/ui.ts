/** Shared pieces: messages, the sheet, and form fields. */
import { AREAS, isHabit, isReady, show, type Resolution } from './calc';
import { nice } from './dates';
import { h } from './dom';

export const byId = (id: string) => document.getElementById(id)!;
export const tone = (r: { area: string }) => (AREAS.includes(r.area) ? r.area : 'Other');
export const message = (error: unknown) => (error instanceof Error ? error.message : "That didn't save. Try again.");
export const describe = (r: Resolution) =>
  !isReady(r) ? 'Needs a type, a target and dates' : isHabit(r) ? `${r.target} ${r.target === 1 ? 'day' : 'days'} a week` : `${show(r, r.target)} by ${nice(r.end)}`;

/* ---------- Messages ---------- */
let timer: ReturnType<typeof setTimeout>;
export function toast(text: string, label?: string, act?: () => void) {
  const el = byId('toast');
  clearTimeout(timer);
  const clear = () => {
    el.replaceChildren();
    el.hidePopover();
  };
  el.replaceChildren(h('span', null, text), ...(label && act ? [h('button', { type: 'button', onclick: () => (clear(), act()) }, label)] : []));
  // Shown again each time, so it sits above an open sheet.
  el.hidePopover();
  el.showPopover();
  timer = setTimeout(clear, act ? 7000 : 2500);
}

/* ---------- Sheets: one thing at a time, over the whole screen ---------- */
export const sheet = () => byId('sheet') as HTMLDialogElement;
export const close = () => sheet().close();
/** The resolution whose record is open, so it can follow changes. */
export const open = { detail: null as string | null };
type Action = { label: string; run: () => void | Promise<void> };

export function openSheet(name: string, action: Action | null, ...content: Parameters<typeof h>[2][]) {
  open.detail = null;
  const problem = h('p', { class: 'bad', role: 'alert' });
  const run = async (button: HTMLButtonElement) => {
    problem.textContent = '';
    button.disabled = true;
    try {
      await action!.run();
    } catch (error) {
      problem.textContent = message(error);
      problem.scrollIntoView({ block: 'center' });
    } finally {
      button.disabled = false;
    }
  };
  const act = action && h('button', { type: 'button', class: 'strong', onclick: () => void run(act as HTMLButtonElement) }, action.label);
  const top = sheet().scrollTop;
  sheet().replaceChildren(
    h('div', { class: 'bar' }, h('button', { type: 'button', onclick: close }, action?.label === 'Save' ? 'Cancel' : 'Close'), act),
    h('div', { class: 'body' }, h('h2', { id: 'sheet-title' }, name), problem, ...content),
  );
  sheet().setAttribute('aria-labelledby', 'sheet-title');
  if (!sheet().open) {
    sheet().showModal();
    sheet().focus({ preventScroll: true }); // the sheet itself, so its first button isn't ringed
  }
  sheet().scrollTop = top;
  return act as HTMLButtonElement | null;
}

/** A button that asks for a second tap before it removes anything. */
export function removeButton(label: string, sure: string, run: () => Promise<void>) {
  const button = h('button', { type: 'button', class: 'quiet' }, label);
  let asked = false;
  button.addEventListener('click', async () => {
    if (!asked) {
      asked = true;
      button.textContent = sure;
      button.className = 'bad';
      return;
    }
    button.disabled = true;
    try {
      await run();
    } catch (error) {
      button.disabled = false;
      toast(message(error));
    }
  });
  return button;
}

/* ---------- Fields ---------- */
export const field = (label: string, control: HTMLElement, hint?: string) => h('label', null, label, control, hint && h('small', null, hint));
type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
/** True when every field is filled in properly. Points at the first that isn't. */
export const valid = (...inputs: Control[]) => inputs.every((i) => i.reportValidity());

/** One choice out of a few, all in view. */
export function choice(legend: string, name: string, options: [value: string, label: string][], current: string, className = '') {
  const inputs = options.map(([value]) => h('input', { type: 'radio', name, value, required: true, checked: value === current }));
  return {
    el: h('fieldset', { class: `choice ${className}` }, h('legend', null, legend), h('div', null, options.map(([, label], i) => h('label', null, inputs[i], h('span', null, label))))),
    first: inputs[0]!,
    get value() {
      return inputs.find((i) => i.checked)?.value ?? '';
    },
    set value(value: string) {
      for (const i of inputs) i.checked = i.value === value;
    },
    onchange(run: () => void) {
      for (const i of inputs) i.addEventListener('change', run);
    },
  };
}
