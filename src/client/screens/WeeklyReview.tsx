import { useState, type FormEvent } from 'react';
import { addDays, formatDate, weekStart } from '../../shared/dates';
import { formatAmount, reviewWeek, totalResult, weekResult } from '../../shared/progress';
import type { AppState, Entry, Resolution, Review } from '../../shared/types';
import { messageOf } from '../api';
import { PaceTrack, WeekDots } from '../components/Progress';
import { CategoryMark, FormError, Header } from '../components/ui';
import { change, showToast } from '../store';

const range = (start: string): string => {
  const end = addDays(start, 6);
  const from = formatDate(start, { month: 'short', day: 'numeric' });
  const to = formatDate(end, start.slice(5, 7) === end.slice(5, 7) ? { day: 'numeric' } : { month: 'short', day: 'numeric' });
  return `${from} – ${to}`;
};

/** Resolutions that were running at some point in that week. */
export const inWeek = (data: AppState, start: string): Resolution[] =>
  data.resolutions.filter((r) => !r.archived && r.startDate <= addDays(start, 6) && r.endDate >= start);

export function WeeklyReview({ data, today }: { data: AppState; today: string }) {
  const start = reviewWeek(today);
  const resolutions = inWeek(data, start);
  const past = data.reviews.filter((review) => review.weekStart !== start && (review.wentWell || review.focus));

  return (
    <>
      <Header title="Weekly review" />
      {resolutions.length > 0 ? (
        <>
          <p className="lead">{range(start)}</p>
          <ul className="cards">
            {resolutions.map((resolution) => (
              <li key={resolution.id}><WeekCard resolution={resolution} entries={data.entries} start={start} today={today} /></li>
            ))}
          </ul>
          <ReviewForm key={start} start={start} saved={data.reviews.find((r) => r.weekStart === start)} share={data.reviews[0]?.shared ?? false} />
        </>
      ) : (
        <NothingYet data={data} today={today} />
      )}
      {past.length > 0 && (
        <section className="card">
          <h2>Earlier weeks</h2>
          <ul className="past-reviews">
            {past.map((review) => (
              <li key={review.weekStart}>
                <strong>{range(review.weekStart)}</strong>
                {review.wentWell && <p>{review.wentWell}</p>}
                {review.focus && <p className="muted">Focus: {review.focus}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function NothingYet({ data, today }: { data: AppState; today: string }) {
  const starts = data.resolutions.filter((r) => !r.archived && r.endDate >= today).map((r) => r.startDate).sort();
  const first = starts[0];
  // The Sunday that ends the first week with something in it.
  const sunday = first && addDays(weekStart(first > today ? first : today), 6);
  return (
    <section className="card empty">
      <h2>Look back once a week</h2>
      <p>
        {sunday
          ? `Your first review opens on ${formatDate(sunday, { weekday: 'long', month: 'long', day: 'numeric' })}. It takes about two minutes.`
          : 'Add a resolution, and your first review opens on the Sunday after it starts.'}
      </p>
    </section>
  );
}

function WeekCard({ resolution, entries, start, today }: { resolution: Resolution; entries: Entry[]; start: string; today: string }) {
  const end = addDays(start, 6);
  const total = resolution.kind === 'total';
  const added = entries
    .filter((e) => e.resolutionId === resolution.id && e.date >= start && e.date <= end)
    .reduce((sum, e) => sum + e.amount, 0);
  const week = weekResult(resolution, entries, start);
  const text = total
    ? added > 0 ? `${formatAmount(resolution, Math.round(added * 100) / 100)} added` : 'Nothing added'
    : week.met ? 'Week kept' : `${week.done} of ${week.target} days`;

  return (
    <article className="card resolution">
      <CategoryMark category={resolution.category} />
      <div className="resolution-text">
        <h2>{resolution.title}</h2>
        <p className={`status${week.met && !total ? ' done' : ''}`}>{text}</p>
      </div>
      {total
        ? <div className="total"><PaceTrack {...totalResult(resolution, entries, today)} category={resolution.category} /></div>
        : <WeekDots {...week} category={resolution.category} />}
      {resolution.why && <p className="why">{resolution.why}</p>}
    </article>
  );
}

/** `share` is what you chose last time. */
function ReviewForm({ start, saved, share }: { start: string; saved?: Review; share: boolean }) {
  const [wentWell, setWentWell] = useState(saved?.wentWell ?? '');
  const [focus, setFocus] = useState(saved?.focus ?? '');
  const [shared, setShared] = useState(saved?.shared ?? share);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await change('PUT', `/reviews/${start}`, { wentWell, focus, shared });
      showToast({ text: 'Review saved' });
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card form" onSubmit={submit}>
      <label className="field">
        <span>What went well?</span>
        <textarea rows={3} maxLength={500} value={wentWell} onChange={(e) => setWentWell(e.target.value)} />
      </label>
      <label className="field">
        <span>One focus for next week</span>
        <input maxLength={140} placeholder="Pack the gym bag the night before" value={focus} onChange={(e) => setFocus(e.target.value)} />
        <small>You'll see this on your Today screen all week.</small>
      </label>
      <label className="switch">
        <span>Share this review with friends</span>
        <input type="checkbox" role="switch" checked={shared} onChange={(e) => setShared(e.target.checked)} />
      </label>
      <FormError message={error} />
      <button type="submit" className="primary" disabled={busy}>{saved ? 'Save changes' : 'Save review'}</button>
    </form>
  );
}
