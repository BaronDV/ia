import type { ResolutionInput } from '../../shared/types';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const TIMES = Array.from({ length: 96 }, (_, i) => {
  const value = `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`;
  const label = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(
    Date.parse(`2027-01-01T${value}:00Z`),
  );
  return { value, label };
});

export const TimeSelect = ({ label, value, onChange }: { label: string; value: string | null; onChange: (value: string | null) => void }) => (
  <label className="field">
    <span>{label}</span>
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">Off</option>
      {TIMES.map((time) => <option key={time.value} value={time.value}>{time.label}</option>)}
    </select>
  </label>
);

export function ReminderFields({ time, days, onChange }: {
  time: string | null;
  days: number;
  onChange: (changes: Partial<ResolutionInput>) => void;
}) {
  return (
    <section className="card form">
      <TimeSelect label="Remind me at" value={time} onChange={(reminderTime) => onChange({ reminderTime })} />
      {time && (
        <fieldset>
          <legend>On these days</legend>
          <div className="segments numbers">
            {DAYS.map((day, i) => (
              <label key={day}>
                <input
                  type="checkbox" aria-label={day} checked={((days >> i) & 1) === 1}
                  onChange={() => {
                    const next = days ^ (1 << i);
                    if (next) onChange({ reminderDays: next });
                  }}
                />
                <span aria-hidden="true">{day[0]}</span>
              </label>
            ))}
          </div>
          <small>Skipped when you've already logged that day or hit your target.</small>
        </fieldset>
      )}
    </section>
  );
}
