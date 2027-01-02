/** The form for one expense: how much, what kind, and who it's for. */
import { today } from '../../today/src/dates';
import { h } from '../../today/src/dom';
import { choice, close, field, message, openSheet, removeButton, toast, valid } from '../../today/src/ui';
import { categories, reshare, respend, shareOut, shared, spend, spending, who, type Entry } from './data';
import { OTHER, money, share, typed, type Shared, type Spent } from './sums';

export const quietly = (save: Promise<unknown>) => void save.catch((error) => toast(message(error)));
/** An amount with the peso sign in front. Phones show their number keys for it. */
export function amountBox(id: string, label: string, centavos: number | null, needed = true) {
  const input = h('input', { id, class: 'big', inputmode: 'decimal', autocomplete: 'off', maxlength: 14, required: needed, value: centavos === null ? null : money(centavos, '') });
  const box = {
    input,
    el: h('label', { class: 'amount' }, label, h('span', null, h('i', { 'aria-hidden': 'true' }, '₱'), input)),
    /** Nothing when it's empty. */
    get value() {
      return input.value.trim() ? typed(input.value) : null;
    },
    /** Says what is wrong with it, if anything. */
    check(zero = false) {
      const amount = box.value;
      input.setCustomValidity(amount === null ? '' : Number.isNaN(amount) ? 'Write an amount, like 180 or 1,250.50.' : !amount && !zero ? 'Write an amount above zero.' : '');
    },
  };
  input.addEventListener('input', () => input.setCustomValidity(''));
  input.addEventListener('change', () => box.value && (input.value = money(box.value, '')));
  return box;
}

export type Any = { own: Spent; both?: undefined } | { both: Shared; own?: undefined };
/** What is saved already, or nothing for a new one. */
export function expenseSheet(old: Any | null, day = today()) {
  const was = old?.own ?? old?.both;
  const { own, both } = old ?? {};
  const all = both ? both.me + both.other : (own?.amount ?? null);
  const amount = amountBox('amount', 'How much?', all);
  const kinds = [...new Set([...categories(), ...(was?.category ? [was.category] : [])])];
  const kind = choice('What kind?', 'kind', kinds.map((name) => [name, name]), was?.category ?? '');
  const name = h('input', { id: 'what', maxlength: 120, autocomplete: 'off', placeholder: 'Lunch, Grab, a movie', value: was && was.name !== was.category ? was.name : null });
  const when = h('input', { id: 'day', type: 'date', required: true, value: was?.day ?? day });
  const how = choice('Who is it for?', 'how', [['me', 'Just me'], ['split', 'Split'], ['treat', 'Treat']], both ? (both.split ? 'split' : 'treat') : 'me');
  const payer = choice('Who paid?', 'payer', [['me', 'Me'], ['other', who.other || 'The other one']], both && both.other > both.me ? 'other' : 'me');
  const means = h('p', { class: 'soft', role: 'status' });
  const suit = () => {
    payer.el.hidden = how.value === 'me';
    const mine = payer.value === 'me';
    const total = amount.value || 0;
    const half = share({ me: mine ? total : 0, other: mine ? 0 : total, split: true });
    means.textContent =
      how.value === 'me' ? '' : how.value === 'treat' ? (mine ? 'All of it counts for you.' : `It counts for ${who.other}, and not for you.`) : Number.isNaN(total) || !total ? 'Half counts for each of you.' : mine ? `${who.other} owes you ${money(total - half)}.` : `You owe ${who.other} ${money(half)}.`;
  };
  how.onchange(suit);
  payer.onchange(suit);
  amount.input.addEventListener('input', suit);
  // Something bought before is the same kind as last time, unless one is picked already.
  name.addEventListener('change', () => {
    const before = spending.rows().find((s) => s.name.toLowerCase() === name.value.trim().toLowerCase() && !s.bill);
    if (!kind.value && before && kinds.includes(before.category)) kind.value = before.category;
  });
  suit();

  function save() {
    const entry: Entry = { amount: amount.value!, name: name.value, category: kind.value || (how.value !== 'me' && kinds.includes('Dates') ? 'Dates' : kinds.includes(OTHER) ? OTHER : ''), day: when.value };
    const two = { ...entry, split: how.value === 'split', paid: payer.value as 'me' | 'other' };
    if (how.value === 'me') {
      if (own) return respend(own, entry);
      // It was for both, so it moves to my own list.
      return both ? spend(entry).then(() => shared.remove(both.id)) : spend(entry);
    }
    if (!both) return own ? shareOut(two).then(() => spending.remove(own.id)) : shareOut(two);
    return reshare(both, two);
  }
  const act = openSheet(
    was ? 'Change this expense' : 'Add an expense',
    {
      label: 'Save',
      run() {
        amount.check();
        if (!valid(amount.input, when)) return;
        close();
        quietly(save());
      },
    },
    amount.el,
    kind.el,
    how.el,
    payer.el,
    means,
    field('What was it? (optional)', name),
    field('Day', when),
    was &&
      h(
        'div',
        null,
        removeButton('Remove this expense', 'Tap again to remove it', async () => {
          const from = own ? spending : shared;
          close();
          toast('Removed', 'Undo', () => quietly(from.putBack(was.id)));
          await from.remove(was.id);
        }),
      ),
  );
  for (const el of [amount.input, name]) el.addEventListener('keydown', (e) => e.key === 'Enter' && act?.click());
  if (!was) amount.input.focus({ preventScroll: true });
}
