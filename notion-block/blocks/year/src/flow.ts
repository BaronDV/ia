/** One question at a time, over the whole page. */
import { h } from '../../today/src/dom';
import { byId } from '../../today/src/ui';

export type Kid = Parameters<typeof h>[2];
export type Ask = { above?: string; heading: string; body: Kid[]; buttons: Kid[]; /** Saves what was typed, whenever you leave. False stops you. */ keep?: () => boolean | void };
/** A question that doesn't apply any more is skipped. */
export type Screen = { when?: () => boolean; show: () => Ask };

let flow: { screens: Screen[]; at: number; done: () => void } | null = null;
let view: { el: HTMLElement; keep?: Ask['keep'] } | null = null;
let draw = () => {};
export const onDraw = (run: () => void) => void (draw = run);

function show() {
  byId('toast').hidePopover();
  view = null;
  draw();
  window.scrollTo(0, 0);
  document.getElementById('ask')?.focus({ preventScroll: true });
}
export function begin(screens: Screen[], done = () => {}) {
  flow = { screens, at: -1, done };
  step(1);
}
export const keepTyped = () => view?.keep?.();
export function leave(finished = false) {
  if (view?.keep?.() === false) return;
  const { done } = flow!;
  flow = view = null;
  if (finished) done();
  draw();
  window.scrollTo(0, 0);
}
function step(by: 1 | -1) {
  if (view?.keep?.() === false) return;
  let to = flow!.at + by;
  while (flow!.screens[to]?.when?.() === false) to += by;
  if (to < 0) return;
  // What was kept is kept. Leaving must not ask again.
  view = null;
  if (to >= flow!.screens.length) return leave(true);
  flow!.at = to;
  show();
}
export const next = () => step(1);
/** Built once, so new data never disturbs what you're typing. */
export function screen() {
  if (!flow) return null;
  if (view) return view.el;
  const { screens, at } = flow;
  const ask = screens[at]!.show();
  const back = screens.slice(0, at).some((s) => s.when?.() !== false);
  const part = (n: number) => `${(n / screens.length) * 100}%`;
  const el = h(
    'div',
    { class: 'plan' },
    h('div', { class: 'bar' }, back ? h('button', { type: 'button', onclick: () => step(-1) }, 'Back') : h('span', null), h('button', { type: 'button', onclick: () => leave() }, 'Close')),
    h('div', { class: 'line', role: 'img', 'aria-label': `Step ${at + 1} of ${screens.length}` }, h('b', { style: `width:${part(at + 1)};--from:${part(at)}` })),
    h('div', { class: 'stack' }, h('div', { class: 'asked' }, ask.above && h('p', { class: 'soft' }, ask.above), h('h1', { id: 'ask', tabindex: '-1', class: ask.heading.length > 50 && 'long' }, ask.heading)), ...ask.body, h('div', { class: 'acts' }, ...ask.buttons)),
  );
  view = { el, keep: ask.keep };
  return el;
}
export const main = (label: string, onclick: () => void) => h('button', { type: 'button', class: 'pill strong', onclick }, label);
