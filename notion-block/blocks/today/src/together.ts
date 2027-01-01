/** The list two people share. Both of their apps read and change the same rows. */
import { archiveTogether, saveTogether, state, type Together } from './data';
import { nice, today } from './dates';
import { h, icon } from './dom';
import { close, field, message, openSheet, removeButton, toast, valid } from './ui';

const monthName = (month: string) => nice(month, { month: 'long' });
function monthPicker(id: string, current = '') {
  const now = today();
  const months = Array.from({ length: 12 }, (_, m) => `${now.slice(0, 4)}-${String(m + 1).padStart(2, '0')}-01`).filter((m) => m.slice(0, 7) >= now.slice(0, 7) || m === current);
  if (current && !months.includes(current)) months.unshift(current);
  return h('select', { id }, h('option', { value: '' }, 'Any time'), months.map((m) => h('option', { value: m, selected: m === current }, monthName(m))));
}

function togetherSheet(item: Together) {
  const name = h('input', { id: 'together-name', required: true, maxlength: 120, value: item.name });
  const month = monthPicker('together-month', item.month);
  openSheet(
    'Together',
    {
      label: 'Save',
      async run() {
        name.setCustomValidity(name.value.trim() ? '' : 'Write what you want to do.');
        if (!valid(name)) return;
        await saveTogether(item.id, { ...item, name: name.value.trim(), month: month.value });
        close();
      },
    },
    field('What', name),
    h('div', { class: 'pick' }, field('When', month)),
    removeButton('Remove this', 'Tap again to remove it', async () => {
      await archiveTogether(item.id);
      close();
      toast('Removed');
    }),
  );
}

/** In the order you'd do them: dated ones first, finished ones last. */
export const togetherInOrder = () =>
  [...state.together].sort((a, b) => Number(a.done) - Number(b.done) || (a.month || '9').localeCompare(b.month || '9'));

let box: { el: HTMLElement; refresh: () => void } | null = null;
/** Made once and kept, so new rows from the other phone never disturb what you're typing. */
export function togetherBox() {
  if (box) {
    box.refresh();
    return box;
  }
  const list = h('ul', null);
  const name = h('input', { id: 'together-new', maxlength: 120, placeholder: 'A weekend away' });
  const month = monthPicker('together-new-month');
  const add = h('button', { type: 'button', class: 'pill' }, 'Add');
  const save = async () => {
    const wish = name.value.trim();
    if (!wish || add.disabled) return name.focus();
    add.disabled = true;
    try {
      await saveTogether(null, { name: wish, month: month.value, done: false });
      if (name.value.trim() === wish) name.value = month.value = '';
    } catch (error) {
      toast(message(error));
    } finally {
      add.disabled = false;
    }
  };
  add.addEventListener('click', () => void save());
  name.addEventListener('keydown', (e) => e.key === 'Enter' && void save());
  const toggle = (item: Together) => void saveTogether(item.id, { ...item, done: !item.done }).catch((error) => toast(message(error)));
  const refresh = () => {
    list.hidden = !state.together.length;
    list.replaceChildren(
      ...togetherInOrder().map((item) =>
        h(
          'li',
          { class: item.done ? 'over' : '' },
          h('button', { type: 'button', class: 'check', role: 'checkbox', 'aria-checked': String(item.done), 'aria-label': `${item.name}: done`, onclick: () => toggle(item) }, h('i', null, item.done && icon('tick'))),
          h('button', { type: 'button', class: 'name', onclick: () => togetherSheet(item) }, item.name),
          item.month && h('span', { class: 'soft' }, monthName(item.month)),
        ),
      ),
    );
  };
  box = { el: h('div', { class: 'stack together' }, list, h('div', { class: 'adder' }, field('Something to do together', name), h('div', { class: 'two' }, h('div', { class: 'pick' }, field('When', month)), add))), refresh };
  refresh();
  return box;
}
