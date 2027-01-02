/** Planning the cutoffs: pay, bills, savings and limits, one question at a time. Everything saves as you go. */
import { h, icon } from '../../today/src/dom';
import { choice, close, field, openSheet, removeButton, toast, valid } from '../../today/src/ui';
import { amountBox, quietly } from './add';
import { addLine, categories, changeLine, now, setPay, standing, sums, usualPay } from './data';
import { nextKey, type Which } from './paydays';
import { BOTH, money, type Kind, type Line } from './sums';

type Kid = Parameters<typeof h>[2];
type Step = 'start' | 'pay' | 'Bill' | 'Saving' | 'Limit' | 'total';
const STEPS: Step[] = ['start', 'pay', 'Bill', 'Saving', 'Limit', 'total'];
const WHEN: [string, string][] = [['10th', 'The 10th'], ['25th', 'The 25th'], [BOTH, 'Both']];
/** The questions about a list, and the lines most people have. */
const LISTS: Record<'Bill' | 'Saving' | 'Limit', { ask: string; hint: string; add: string; one: string; ideas: () => string[] }> = {
  Bill: { ask: 'Which bills do you pay every month?', hint: 'Rent, load, subscriptions. Each one comes off the cutoff that pays it.', add: 'Add a bill', one: 'bill', ideas: () => ['Rent', 'Electricity', 'Water', 'Internet', 'Phone', 'Subscriptions', 'Insurance', 'Family'] },
  Saving: { ask: 'What do you want to put away?', hint: 'It comes off your pay first, so you never have to save what’s left.', add: 'Add savings', one: 'saving', ideas: () => ['Savings', 'Emergency fund', 'Travel'] },
  Limit: { ask: 'Want a limit on anything?', hint: 'Only for what gets away from you. The rest just counts.', add: 'Add a limit', one: 'limit', ideas: categories },
};

let at = 0;
/** Opened from the last screen to change one thing, so the next tap goes back there. */
let single = false;
let view: { at: number; el: HTMLElement; refresh?: () => void; save?: () => boolean } | null = null;
export function openForm(last = false) {
  at = last ? STEPS.length - 1 : 0;
  single = false;
  view = null;
}

/** One bill, saving or limit. */
function lineSheet(kind: 'Bill' | 'Saving' | 'Limit', line: Line | null, name = '') {
  const what = h('input', { id: 'line', maxlength: 60, required: true, autocomplete: 'off', value: line?.name ?? name });
  const kinds = choice('What kind?', 'limit', categories().map((c) => [c, c]), line?.name ?? name);
  const amount = amountBox('line-amount', kind === 'Limit' ? 'At most, each cutoff' : 'How much?', line?.amount ?? null);
  const when = choice(kind === 'Saving' ? 'From which cutoff?' : 'Which cutoff pays it?', 'when', WHEN, line?.cutoff || (kind === 'Saving' ? BOTH : ''));
  const act = openSheet(
    line ? `Change this ${LISTS[kind].one}` : LISTS[kind].add,
    {
      label: 'Save',
      run() {
        amount.check();
        const title = kind === 'Limit' ? kinds.value : what.value.trim();
        what.value = what.value.trim();
        if (!valid(...(kind === 'Limit' ? [kinds.first] : [what]), amount.input, ...(kind === 'Limit' ? [] : [when.first]))) return;
        close();
        const values = { name: title, amount: amount.value!, cutoff: kind === 'Limit' ? BOTH : when.value };
        const same = kind === 'Limit' && !line ? standing('Limit').find((l) => l.name === title) : line;
        quietly(same ? changeLine(same, values) : addLine({ kind, ...values }));
      },
    },
    kind === 'Limit' ? kinds.el : field(kind === 'Bill' ? 'What is it?' : 'What is it for?', what),
    amount.el,
    kind !== 'Limit' && when.el,
    kind !== 'Limit' && h('p', { class: 'soft small' }, 'Both means this amount each cutoff.'),
    line &&
      h('div', null, removeButton(`Remove this ${LISTS[kind].one}`, 'Tap again to remove it', async () => {
        close();
        await changeLine(line);
        toast('Removed');
      })),
  );
  amount.input.addEventListener('keydown', (e) => e.key === 'Enter' && act?.click());
  if (name || line) amount.input.focus({ preventScroll: true });
}

/** What the next two cutoffs look like before anything is spent. */
function totals() {
  const { key } = now();
  return [key, nextKey(key)]
    .sort((a, b) => a.slice(-2).localeCompare(b.slice(-2)))
    .map((one) => {
      const s = sums(one);
      const fixed = (all: typeof s.bills) => all.reduce((n, b) => n + b.line.amount, 0);
      const [bills, savings] = [fixed(s.bills), fixed(s.savings)];
      const left = s.pay === null ? null : s.pay - bills - savings;
      const row = (name: string, amount: string) => h('div', null, h('span', null, name), h('span', null, amount));
      return h(
        'section',
        { class: 'total' },
        h('h2', null, `Paid on the ${one.endsWith('10') ? '10th' : '25th'}`),
        h('p', { class: 'free' }, h('b', null, left === null ? '—' : money(left)), ` ${left !== null && left < 0 ? 'short' : 'left to spend'}`),
        h('div', { class: 'sum' }, row('Pay', s.pay === null ? 'Not filled in' : money(s.pay)), bills > 0 && row('Bills', money(-bills)), savings > 0 && row('Savings', money(-savings))),
      );
    });
}

export function formScreen(leave: () => void, render: () => void) {
  if (view?.at === at) {
    view.refresh?.();
    return view.el;
  }
  const last = STEPS.length - 1;
  const step = STEPS[at]!;
  const go = (to: number, one = false) => {
    if (view?.save && !view.save()) return;
    at = to;
    single = one;
    view = null;
    render();
    window.scrollTo(0, 0);
    document.getElementById('ask')?.focus({ preventScroll: true });
  };
  const quit = () => {
    if (view?.save && !view.save()) return;
    view = null;
    leave();
  };
  const next = h('button', { type: 'button', class: 'pill strong', onclick: () => go(single ? last : at + 1) }, single ? 'Done' : step === 'start' ? 'Start' : 'Next');
  const frame = (heading: string, ...content: Kid[]) =>
    h(
      'div',
      { class: `plan ${step === 'total' ? 'wide' : ''}` },
      h('div', { class: 'bar' }, at > 0 ? h('button', { type: 'button', onclick: () => go(single ? last : at - 1) }, 'Back') : h('span', null), h('button', { type: 'button', onclick: quit }, 'Close')),
      h('div', { class: 'line', role: 'img', 'aria-label': `Step ${at + 1} of ${STEPS.length}` }, h('b', { style: `width:${(at / last) * 100}%;--from:${(Math.max(0, at - 1) / last) * 100}%` })),
      h('div', { class: 'stack' }, h('h1', { id: 'ask', tabindex: '-1' }, heading), ...content),
    );
  let el: HTMLElement;
  let refresh: (() => void) | undefined;
  let save: (() => boolean) | undefined;
  if (step === 'start') {
    el = frame('Plan your cutoffs', h('p', { class: 'lead' }, 'Your pay, your bills and what you put away. Then you’ll know what’s left to spend, every cutoff.'), h('p', { class: 'soft' }, 'It saves as you go. Skip anything you like.'), h('div', null, next));
  } else if (step === 'pay') {
    const boxes = (['10th', '25th'] as Which[]).map((which) => ({ which, box: amountBox(`pay-${which}`, `On the ${which}`, usualPay(which)?.amount ?? null, false) }));
    save = () => {
      for (const { box } of boxes) box.check(true);
      if (!valid(...boxes.map(({ box }) => box.input))) return false;
      for (const { which, box } of boxes) quietly(setPay(which, box.value));
      return true;
    };
    for (const { box } of boxes) box.input.addEventListener('keydown', (e) => e.key === 'Enter' && next.click());
    el = frame('What’s your pay?', h('p', { class: 'soft' }, 'What lands in your account, after tax and deductions.'), h('div', { class: 'two pays' }, boxes.map(({ box }) => box.el)), h('div', null, next));
  } else if (step === 'total') {
    const body = h('div', { class: 'totals' });
    const parts = h('ul', null);
    refresh = () => {
      body.replaceChildren(...totals());
      const count = (kind: Kind, one: string, more: string) => `${standing(kind).length} ${standing(kind).length === 1 ? one : more}`;
      const rows: [string, string, number][] = [['Pay', usualPay('10th') || usualPay('25th') ? 'Filled in' : 'Not filled in', 1], ['Bills', count('Bill', 'bill', 'bills'), 2], ['Savings', count('Saving', 'line', 'lines'), 3], ['Limits', count('Limit', 'limit', 'limits'), 4]];
      parts.replaceChildren(...rows.map(([name, says, to]) => h('li', null, h('button', { type: 'button', class: 'name', 'aria-label': `Change ${name.toLowerCase()}`, onclick: () => go(to, true) }, h('span', null, name), h('small', { class: 'soft' }, says), icon('next')))));
    };
    refresh();
    el = frame('What’s left to spend', body, parts, h('div', null, h('button', { type: 'button', class: 'pill strong', onclick: quit }, 'Done')));
  } else {
    const { ask, hint, add, ideas } = LISTS[step];
    const list = h('ul', null);
    const chips = h('div', { class: 'chips' });
    refresh = () => {
      const all = standing(step);
      list.hidden = !all.length;
      list.replaceChildren(
        ...all.map((l) => h('li', null, h('button', { type: 'button', class: 'name', 'aria-label': `Change ${l.name}`, onclick: () => lineSheet(step, l) }, h('span', null, l.name), h('small', { class: 'soft' }, step === 'Limit' ? 'Each cutoff' : l.cutoff === BOTH ? 'Both cutoffs' : `The ${l.cutoff}`)), h('b', null, money(l.amount)))),
      );
      chips.replaceChildren(...ideas().filter((idea) => !all.some((l) => l.name.toLowerCase() === idea.toLowerCase())).map((idea) => h('button', { type: 'button', onclick: () => lineSheet(step, null, idea) }, idea)));
    };
    refresh();
    el = frame(ask, h('p', { class: 'soft' }, hint), list, chips, h('div', { class: 'acts' }, next, h('button', { type: 'button', class: 'pill', onclick: () => lineSheet(step, null) }, add)));
  }
  view = { at, el, refresh, save };
  return el;
}
