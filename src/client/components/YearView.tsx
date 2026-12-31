import { addDays, daysBetween, formatDate, weekday } from '../../shared/dates';
import type { Entry, Resolution } from '../../shared/types';

interface Month {
  first: string;
  days: number;
}

const nextMonth = (first: string): string => {
  const [year, month] = first.split('-').map(Number) as [number, number];
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
};

/** Up to 12 months of the resolution, moved along so that today is included. */
function monthsOf(resolution: Resolution, today: string): Month[] {
  const months: Month[] = [];
  for (let first = `${resolution.startDate.slice(0, 7)}-01`; first <= resolution.endDate; first = nextMonth(first)) {
    months.push({ first, days: daysBetween(first, nextMonth(first)) });
  }
  const now = months.findIndex((month) => month.first.slice(0, 7) === today.slice(0, 7));
  const from = Math.max(0, now - 11);
  return months.slice(from, from + 12);
}

export function YearView({ resolution, entries, today }: { resolution: Resolution; entries: Entry[]; today: string }) {
  const done = new Set(entries.filter((entry) => entry.resolutionId === resolution.id).map((entry) => entry.date));
  return (
    <div className={`months ${resolution.category}`}>
      {monthsOf(resolution, today).map(({ first, days }) => {
        const dates = Array.from({ length: days }, (_, i) => addDays(first, i));
        const count = dates.filter((date) => done.has(date)).length;
        return (
          <div key={first} role="img" aria-label={`${formatDate(first, { month: 'long', year: 'numeric' })}: ${count} ${count === 1 ? 'day' : 'days'}`}>
            <p aria-hidden="true">{formatDate(first, { month: 'short' })}</p>
            <div className="month">
              {dates.map((date, i) => {
                const outside = date < resolution.startDate || date > resolution.endDate;
                const state = done.has(date) ? 'done' : outside ? 'outside' : date > today ? 'ahead' : 'missed';
                return (
                  <span
                    key={date}
                    className={`${state}${date === today ? ' today' : ''}`}
                    style={i === 0 ? { gridColumnStart: weekday(date) + 1 } : undefined}
                  />
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
