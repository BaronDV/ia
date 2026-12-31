import { useState, type FormEvent } from 'react';
import type { Entry, Resolution } from '../../shared/types';
import { parseAmount } from '../device';
import { putEntry, removeEntries, showToast } from '../store';
import { FormError, Sheet } from './ui';

interface Props {
  resolution: Resolution;
  today: string;
  /** Changes this entry when given, and adds a new one otherwise. */
  entry?: Entry;
  onClose: () => void;
}

export function LogSheet({ resolution, today, entry, onClose }: Props) {
  const total = resolution.kind === 'total';
  const lastDay = today < resolution.endDate ? today : resolution.endDate;
  const [amount, setAmount] = useState(entry ? String(entry.amount) : '');
  const [date, setDate] = useState(entry?.date ?? lastDay);
  const [note, setNote] = useState(entry?.note ?? '');
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = total ? parseAmount(amount) : 1;
    if (value === null) return setError('Enter an amount above zero.');
    if (!date || date < resolution.startDate || date > lastDay) {
      return setError('Choose a day between the start of this resolution and today.');
    }
    putEntry({ id: entry?.id ?? crypto.randomUUID(), resolutionId: resolution.id, date, amount: value, note: note.trim() });
    showToast({ text: entry ? 'Entry changed' : 'Logged' });
    onClose();
  };

  return (
    <Sheet title={entry ? 'Change entry' : `Log ${resolution.title}`} onClose={onClose}>
      <form onSubmit={submit} className="form">
        {total && (
          <label className="field">
            <span>Amount{resolution.unit && ` (${resolution.unit})`}</span>
            <input
              className="amount" inputMode="decimal" autoComplete="off" autoFocus value={amount}
              placeholder={String(resolution.step)} onChange={(e) => setAmount(e.target.value)}
            />
          </label>
        )}
        <label className="field">
          <span>Day</span>
          <input type="date" required value={date} min={resolution.startDate} max={lastDay} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="field">
          <span>Note <em>optional</em></span>
          <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </label>
        <FormError message={error} />
        <div className="actions">
          <button type="submit" className="primary">{entry ? 'Save changes' : 'Log it'}</button>
          <button type="button" onClick={onClose}>Cancel</button>
        </div>
        {entry && (
          <button
            type="button"
            className="danger quiet"
            onClick={() => {
              removeEntries([entry]);
              showToast({ text: 'Entry deleted', undo: () => putEntry(entry) });
              onClose();
            }}
          >
            Delete entry
          </button>
        )}
      </form>
    </Sheet>
  );
}
