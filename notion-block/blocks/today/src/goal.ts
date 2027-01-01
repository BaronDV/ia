/** The form for adding or changing one resolution. */
import { AREAS, HABIT, isHabit, TOTAL, type Resolution } from './calc';
import { archiveGoal, saveGoal } from './data';
import { today } from './dates';
import { h } from './dom';
import { choice, close, field, openSheet, removeButton, toast, valid } from './ui';

export function goalSheet(r: Resolution | null) {
  const name = h('input', { id: 'name', required: true, maxlength: 80, value: r?.name });
  const why = h('textarea', { id: 'why', rows: 2 });
  why.value = r?.why ?? '';
  const areas = [...new Set([...AREAS, ...(r?.area ? [r.area] : [])])];
  const area = choice('Area', 'area', areas.map((a) => [a, a]), r?.area ?? '');
  const type = choice('How will you count it?', 'type', [[HABIT, 'Days a week'], [TOTAL, 'A total for the year']], r?.type || HABIT);
  const days = choice('Days a week', 'days', Array.from({ length: 7 }, (_, i) => [String(i + 1), String(i + 1)]), String(r && isHabit(r) ? Math.min(7, Math.max(1, Math.round(r.target))) : 3), 'days');
  const target = h('input', { id: 'target', type: 'number', inputmode: 'decimal', min: '0.01', step: 'any', required: true, value: r && !isHabit(r) ? r.target || null : null });
  const unit = h('input', { id: 'unit', maxlength: 20, placeholder: 'books, km', value: r && !isHabit(r) ? r.unit : null });
  const start = h('input', { id: 'start', type: 'date', required: true, value: r?.start || today() });
  const end = h('input', { id: 'end', type: 'date', required: true, value: r?.end || `${today().slice(0, 4)}-12-31` });
  const dates = h('details', null, h('summary', null, 'Start and end dates'), h('div', { class: 'two' }, field('Start', start), field('End', end)));
  const total = h('div', { class: 'two' }, field('Target for the year', target), field('Unit', unit));
  const suit = () => {
    days.el.hidden = type.value !== HABIT;
    total.hidden = type.value === HABIT;
  };
  type.onchange(suit);
  area.onchange(() => {
    if (area.value !== 'Money') return;
    if (!unit.value) unit.value = '₱';
    if (!r) type.value = TOTAL;
    suit();
  });
  suit();
  openSheet(
    r ? 'Edit resolution' : 'New resolution',
    {
      label: 'Save',
      async run() {
        const habit = type.value === HABIT;
        end.setCustomValidity(end.value && end.value < start.value ? 'Choose a day after the start.' : '');
        name.setCustomValidity(name.value.trim() ? '' : 'Give it a name.');
        if (!start.checkValidity() || !end.checkValidity()) dates.open = true;
        if (!valid(name, area.first, ...(habit ? [] : [target]), start, end)) return;
        await saveGoal(r?.id ?? null, {
          name: name.value.trim(),
          area: area.value,
          type: type.value,
          target: habit ? Number(days.value) : Number(target.value),
          unit: unit.value.trim(),
          why: why.value.trim(),
          start: start.value,
          end: end.value,
        });
        close();
        toast('Saved');
      },
    },
    field('Resolution', name),
    area.el,
    type.el,
    days.el,
    total,
    field('Why it matters to you', why, 'Today shows you this when you fall behind.'),
    dates,
    r &&
      removeButton('Remove this resolution', 'Tap again to remove it', async () => {
        await archiveGoal(r.id, true);
        close();
        toast(`${r.name}: removed`, 'Undo', () => void archiveGoal(r.id, false).catch(() => toast("That didn't work. Look in your Resolutions database's archive.")));
      }),
  );
}
