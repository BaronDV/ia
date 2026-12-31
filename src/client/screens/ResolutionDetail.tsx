import { useState } from 'react';
import { formatDate, weekStart } from '../../shared/dates';
import { formatAmount, formatNumber, isActive, pastWeeks, status, totalResult, weekResult } from '../../shared/progress';
import type { AppState, Entry, Resolution } from '../../shared/types';
import { messageOf } from '../api';
import { LogSheet } from '../components/LogSheet';
import { PaceChart } from '../components/PaceChart';
import { PaceTrack, WeekDots } from '../components/Progress';
import { FormError, Header, Link, Sheet } from '../components/ui';
import { YearView } from '../components/YearView';
import { leaveWhenDone } from '../router';
import { change, showToast } from '../store';

const PAGE = 10;

export function ResolutionDetail({ resolution, data, today }: { resolution: Resolution; data: AppState; today: string }) {
  const [sheet, setSheet] = useState<'log' | 'delete' | Entry | null>(null);
  const [shown, setShown] = useState(PAGE);
  const entries = data.entries.filter((entry) => entry.resolutionId === resolution.id).reverse();
  const state = status(resolution, data.entries, today);
  const started = today >= resolution.startDate;

  const archive = async () => {
    const leave = leaveWhenDone();
    try {
      await change('PUT', `/resolutions/${resolution.id}`, { ...resolution, archived: !resolution.archived });
      showToast({ text: resolution.archived ? 'Back on your Today screen' : 'Archived. Find it in Settings' });
      if (!resolution.archived) leave();
    } catch (error) {
      showToast({ text: messageOf(error) });
    }
  };

  return (
    <>
      <Header title={resolution.title} back action={<Link to={`/r/${resolution.id}/edit`} className="text-button">Edit</Link>} />
      {resolution.why && <p className="why">{resolution.why}</p>}

      <section className="card">
        <Summary resolution={resolution} data={data} today={today} />
        <p className={`status ${state.tone}`}>{state.text}</p>
        {started && !resolution.archived && (
          <button type="button" className="primary" onClick={() => setSheet('log')}>Log an entry</button>
        )}
      </section>

      {started && (
        <section className="card">
          <h2>{resolution.kind === 'total' ? 'Your pace' : 'Your year'}</h2>
          {resolution.kind === 'total'
            ? <PaceChart resolution={resolution} entries={data.entries} today={today} />
            : <YearView resolution={resolution} entries={data.entries} today={today} />}
        </section>
      )}

      <section className="card">
        <h2>Entries</h2>
        {entries.length === 0 ? (
          <p className="muted">{started ? 'Nothing logged yet.' : `Logging opens on ${formatDate(resolution.startDate, { month: 'long', day: 'numeric' })}.`}</p>
        ) : (
          <ul className="entries">
            {entries.slice(0, shown).map((entry) => (
              <li key={entry.id}>
                <button type="button" onClick={() => setSheet(entry)}>
                  <span>{formatDate(entry.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
                  {resolution.kind === 'total' && <strong>{formatAmount(resolution, entry.amount)}</strong>}
                  {entry.note && <span className="note">{entry.note}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {entries.length > shown && (
          <button type="button" className="quiet" onClick={() => setShown(shown + 50)}>Show more</button>
        )}
      </section>

      <div className="actions">
        <button type="button" onClick={() => void archive()}>{resolution.archived ? 'Bring back' : 'Archive'}</button>
        <button type="button" className="danger" onClick={() => setSheet('delete')}>Delete</button>
      </div>

      {sheet === 'log' && <LogSheet resolution={resolution} today={today} onClose={() => setSheet(null)} />}
      {sheet === 'delete' && <DeleteSheet resolution={resolution} count={entries.length} onClose={() => setSheet(null)} />}
      {sheet && typeof sheet === 'object' && (
        <LogSheet resolution={resolution} today={today} entry={sheet} onClose={() => setSheet(null)} />
      )}
    </>
  );
}

function Summary({ resolution, data, today }: { resolution: Resolution; data: AppState; today: string }) {
  if (resolution.kind === 'total') {
    const total = totalResult(resolution, data.entries, today);
    return (
      <>
        <p className="figure">
          {formatNumber(resolution, total.sum)} <span>of {formatAmount(resolution, resolution.target)}</span>
        </p>
        <PaceTrack {...total} category={resolution.category} />
      </>
    );
  }
  const weeks = pastWeeks(resolution, data.entries, today);
  const week = weekResult(resolution, data.entries, weekStart(today));
  return (
    <>
      {weeks.length > 0 && (
        <p className="figure">
          {weeks.filter((w) => w.met).length} <span>of {weeks.length} {weeks.length === 1 ? 'week' : 'weeks'} kept</span>
        </p>
      )}
      {isActive(resolution, today) && <WeekDots {...week} category={resolution.category} today={today} />}
    </>
  );
}

function DeleteSheet({ resolution, count, onClose }: { resolution: Resolution; count: number; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    const leave = leaveWhenDone();
    setBusy(true);
    try {
      await change('DELETE', `/resolutions/${resolution.id}`);
      showToast({ text: 'Resolution deleted' });
      leave();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <Sheet title={`Delete ${resolution.title}?`} onClose={onClose}>
      <p>
        {count > 0 ? `Its ${count === 1 ? 'entry' : `${count} entries`} will be deleted too. ` : ''}
        This can't be undone. Archiving hides it and keeps the history.
      </p>
      <FormError message={error} />
      <div className="actions">
        <button type="button" className="danger" disabled={busy} onClick={() => void remove()}>Delete</button>
        <button type="button" onClick={onClose}>Keep it</button>
      </div>
    </Sheet>
  );
}
