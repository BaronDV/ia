/** One thing at a time, over the whole screen. */
import { h } from '../../today/src/dom';
import { sheet } from '../../today/src/ui';
import { render } from './app';
import { clearToast } from './rich';

type Kid = Parameters<typeof h>[2];
export type Ask = { above?: Kid; heading: Kid[]; /** How long the heading is, to size it. */ long?: boolean; /** Uses more of a big screen. */ wide?: boolean; body: Kid[]; buttons: Kid[]; /** Saves what was typed, whenever you leave. */ keep?: () => void };
export type Screen = () => Ask;

let flow: { screens: Screen[]; at: number; top: number } | null = null;
let view: { el: HTMLElement; keep?: () => void } | null = null;

function show() {
  clearToast(); // it belongs to the last screen
  view = null;
  render();
  window.scrollTo(0, 0);
  document.getElementById('ask')?.focus({ preventScroll: true });
}
export function begin(screens: Screen[], at = 0) {
  flow = { screens, at, top: flow?.top ?? window.scrollY };
  show();
}
export const keepTyped = () => view?.keep?.();
export function leave() {
  keepTyped();
  clearToast();
  const top = flow?.top ?? 0;
  flow = view = null;
  render();
  window.scrollTo(0, top);
  document.querySelector<HTMLElement>('.end, h1')?.focus({ preventScroll: true });
}
function step(by: 1 | -1) {
  keepTyped();
  const to = flow!.at + by;
  if (to < 0) return;
  if (to >= flow!.screens.length) return leave();
  flow!.at = to;
  show();
}
export const next = () => step(1);
/** Asks this one again, just before the end. */
export const again = (screen: Screen) => void flow!.screens.splice(-1, 0, screen);

/** Enter for the dark button, the right arrow for the one next to it, the left arrow to go back, and Escape to close. */
const buttons = () => [...(view?.el.querySelectorAll<HTMLElement>('.acts button:not([hidden])') ?? [])];
export function pressed(e: KeyboardEvent) {
  const on = e.target as HTMLElement;
  if (!flow || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || sheet().open) return;
  if (on.closest('input, textarea, pre')) return;
  // A number picks that choice, and the down arrow opens "Show me".
  const choice = view?.el.querySelector<HTMLElement>(`[data-key="${CSS.escape(e.key)}"]`);
  const fold = e.key === 'ArrowDown' && view?.el.querySelector<HTMLDetailsElement>(FOLD);
  if (choice || fold) {
    e.preventDefault();
    return choice ? choice.click() : void ((fold as HTMLDetailsElement).open = true);
  }
  const go = { Enter: on.closest('button, a, summary') ? undefined : () => buttons()[0]?.click(), ArrowRight: () => buttons()[1]?.click(), ArrowLeft: () => step(-1), Escape: leave }[e.key];
  if (!go) return;
  e.preventDefault();
  go();
}
/** Says so where there is a keyboard. What the keys do follows the screen, because an answer brings new buttons. */
function hints(screen: HTMLElement, back: boolean) {
  const keys = h('p', { class: 'keys small soft', 'aria-hidden': 'true' });
  const fill = () => {
    const [first, second] = [...screen.querySelectorAll<HTMLElement>('.acts button:not([hidden])')];
    const picks = screen.querySelectorAll('button[data-key]').length;
    const key = (name: string, does: string) => h('span', null, h('kbd', null, name), ` ${does}`);
    const all = [picks && key(`1–${picks}`, 'Pick'), screen.querySelector(FOLD) && key('↓', 'Show me'), first?.matches('.strong') && key('Enter', first.textContent!), second && key('→', second.textContent!), back && key('←', 'Back')];
    keys.replaceChildren(...all.filter((x): x is HTMLElement => x instanceof HTMLElement));
  };
  fill();
  screen.addEventListener('click', () => queueMicrotask(fill));
  screen.addEventListener('toggle', fill, true);
  screen.append(keys);
}
const FOLD = '.showme:not([open])';

/** The screen to show, or nothing. It is built once, so new data never disturbs what you're typing. */
export function flowScreen() {
  if (!flow) return null;
  if (view) return view.el;
  const { screens, at } = flow;
  const ask = screens[at]!();
  const steps = h(
    'div',
    { class: 'stack step' },
    h('div', { class: 'asked' }, ask.above && h('p', { class: 'soft' }, ask.above), h('h1', { id: 'ask', tabindex: '-1', class: ask.long && 'long' }, ...ask.heading)),
    ...ask.body,
    ask.buttons.length > 0 && h('div', { class: 'acts' }, ...ask.buttons),
  );
  hints(steps, at > 0);
  const el = h(
    'div',
    { class: `plan ${ask.wide ? 'roomy' : ''}` },
    h('div', { class: 'bar' }, at ? h('button', { type: 'button', onclick: () => step(-1) }, 'Back') : h('span', null), h('button', { type: 'button', onclick: leave }, 'Close')),
    h('div', { class: 'line', role: 'img', 'aria-label': `${at + 1} of ${screens.length}` }, h('b', { style: `width:${((at + 1) / screens.length) * 100}%;--from:${(at / screens.length) * 100}%` })),
    steps,
  );
  view = { el, keep: ask.keep };
  return el;
}

export const main = (label: string, onclick: () => void) => h('button', { type: 'button', class: 'pill strong', onclick }, label);
export const other = (label: string, onclick: () => void) => h('button', { type: 'button', class: 'pill', onclick }, label);
export const quiet = (label: string, onclick: () => void) => h('button', { type: 'button', class: 'quiet', onclick }, label);
