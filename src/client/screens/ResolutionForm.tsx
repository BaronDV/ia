import { useState, type FormEvent } from 'react';
import { defaultPeriod } from '../../shared/dates';
import type { Category, Resolution, ResolutionInput } from '../../shared/types';
import { messageOf } from '../api';
import { ReminderFields } from '../components/ReminderFields';
import { CategoryMark, FormError, Header } from '../components/ui';
import { parseAmount } from '../device';
import { leaveWhenDone } from '../router';
import { change, showToast } from '../store';

const EVERY_DAY = 127;
const FRIDAY = 1 << 4;

type Template = Pick<ResolutionInput, 'title' | 'category' | 'kind' | 'target' | 'unit' | 'step' | 'reminderDays'> & { label: string };

const TEMPLATES: Template[] = [
  { label: 'Work out every week', title: 'Work out', category: 'fitness', kind: 'weekly', target: 3, unit: '', step: 1, reminderDays: EVERY_DAY },
  { label: 'Cover a distance', title: 'Run 500 km', category: 'fitness', kind: 'total', target: 500, unit: 'km', step: 5, reminderDays: EVERY_DAY },
  { label: 'Save money', title: 'Emergency fund', category: 'money', kind: 'total', target: 1000, unit: '$', step: 20, reminderDays: FRIDAY },
  { label: 'Read more books', title: 'Read 12 books', category: 'learning', kind: 'total', target: 12, unit: 'books', step: 1, reminderDays: EVERY_DAY },
  { label: 'Study or practise', title: 'Practise Spanish', category: 'learning', kind: 'weekly', target: 4, unit: '', step: 1, reminderDays: EVERY_DAY },
  { label: 'Something else', title: '', category: 'other', kind: 'weekly', target: 3, unit: '', step: 1, reminderDays: EVERY_DAY },
];

const CATEGORIES: { value: Category; label: string }[] = [
  { value: 'fitness', label: 'Fitness' },
  { value: 'money', label: 'Money' },
  { value: 'learning', label: 'Learning' },
  { value: 'other', label: 'Other' },
];

export function ResolutionForm({ today, resolution }: { today: string; resolution?: Resolution }) {
  const [initial, setInitial] = useState<ResolutionInput | null>(resolution ?? null);
  if (initial) return <Editor initial={initial} resolution={resolution} />;
  return (
    <>
      <Header title="New resolution" back />
      <p className="lead">Pick the closest one. You can change everything next.</p>
      <ul className="cards">
        {TEMPLATES.map(({ label, ...template }) => (
          <li key={label}>
            <button
              type="button"
              className="card choice"
              onClick={() =>
                setInitial({
                  ...template,
                  ...defaultPeriod(today),
                  why: '',
                  shared: false,
                  // Friends see money as a percentage unless you choose otherwise.
                  shareAmounts: template.category !== 'money',
                  reminderTime: '18:00',
                })
              }
            >
              <CategoryMark category={template.category} />
              <span>{label}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Editor({ initial, resolution }: { initial: ResolutionInput; resolution?: Resolution }) {
  const [form, setForm] = useState(initial);
  const [target, setTarget] = useState(String(initial.target));
  const [step, setStep] = useState(String(initial.step));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (changes: Partial<ResolutionInput>) => setForm((f) => ({ ...f, ...changes }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const total = form.kind === 'total';
    const amounts = total ? { target: parseAmount(target), step: parseAmount(step) } : { target: form.target, step: 1 };
    if (!amounts.target || !amounts.step) return setError('Enter amounts above zero.');
    setBusy(true);
    setError(null);
    const leave = leaveWhenDone();
    try {
      const input = { ...form, ...amounts, unit: total ? form.unit : '' };
      if (resolution) {
        await change('PUT', `/resolutions/${resolution.id}`, { ...input, archived: resolution.archived });
      } else {
        await change('POST', '/resolutions', input);
      }
      showToast({ text: resolution ? 'Changes saved' : 'Resolution added' });
      leave();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };

  return (
    <>
      <Header title={resolution ? 'Edit resolution' : 'New resolution'} back />
      <form className="form" onSubmit={submit}>
        <section className="card form">
          <label className="field">
            <span>Name</span>
            <input required maxLength={80} value={form.title} onChange={(e) => set({ title: e.target.value })} />
          </label>
          <label className="field">
            <span>Why it matters to you <em>optional, always private</em></span>
            <textarea rows={2} maxLength={300} value={form.why} onChange={(e) => set({ why: e.target.value })} />
          </label>
          <fieldset>
            <legend>Area</legend>
            <div className="segments four">
              {CATEGORIES.map(({ value, label }) => (
                <label key={value}>
                  <input type="radio" name="category" checked={form.category === value} onChange={() => set({ category: value })} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </section>

        <section className="card form">
          {!resolution && (
            <fieldset>
              <legend>How will you measure it?</legend>
              <div className="segments">
                <label>
                  <input type="radio" name="kind" checked={form.kind === 'weekly'} onChange={() => set({ kind: 'weekly', target: Math.min(form.target, 7) })} />
                  <span>Days a week</span>
                </label>
                <label>
                  <input type="radio" name="kind" checked={form.kind === 'total'} onChange={() => set({ kind: 'total' })} />
                  <span>A yearly total</span>
                </label>
              </div>
            </fieldset>
          )}
          {form.kind === 'weekly' ? (
            <fieldset>
              <legend>Days a week</legend>
              <div className="segments numbers">
                {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                  <label key={n}>
                    <input type="radio" name="days" checked={form.target === n} onChange={() => set({ target: n })} />
                    <span>{n}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <>
              <div className="field-row">
                <label className="field">
                  <span>Target</span>
                  <input required inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
                </label>
                <label className="field">
                  <span>{form.category === 'money' ? 'Currency' : 'Unit'}</span>
                  <input maxLength={12} autoCapitalize="none" value={form.unit} onChange={(e) => set({ unit: e.target.value })} />
                </label>
              </div>
              <label className="field">
                <span>One-tap amount</span>
                <input required inputMode="decimal" value={step} onChange={(e) => setStep(e.target.value)} />
                <small>What the button on the Today screen adds.</small>
              </label>
            </>
          )}
          <div className="field-row">
            <label className="field">
              <span>Starts</span>
              <input type="date" required value={form.startDate} onChange={(e) => set({ startDate: e.target.value })} />
            </label>
            <label className="field">
              <span>Ends</span>
              <input type="date" required value={form.endDate} onChange={(e) => set({ endDate: e.target.value })} />
            </label>
          </div>
        </section>

        <ReminderFields time={form.reminderTime} days={form.reminderDays} onChange={set} />

        <section className="card form">
          <label className="switch">
            <span>Friends can see this</span>
            <input type="checkbox" role="switch" checked={form.shared} onChange={(e) => set({ shared: e.target.checked })} />
          </label>
          {form.shared && form.kind === 'total' && (
            <label className="switch">
              <span>Show them amounts too</span>
              <input type="checkbox" role="switch" checked={form.shareAmounts} onChange={(e) => set({ shareAmounts: e.target.checked })} />
            </label>
          )}
          {form.shared && (
            <small>
              They see the name and your progress{form.kind === 'total' && !form.shareAmounts && ' as a percentage'}. Your reason and notes stay private.
            </small>
          )}
        </section>

        <FormError message={error} />
        <button type="submit" className="primary" disabled={busy}>{resolution ? 'Save changes' : 'Add resolution'}</button>
      </form>
    </>
  );
}
