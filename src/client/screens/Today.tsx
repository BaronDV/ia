import { useState } from 'react';
import { addDays, daysBetween, formatDate, weekday, weekStart } from '../../shared/dates';
import { formatAmount, formatNumber, isActive, loggedOn, reviewWeek, status, totalResult, weekResult } from '../../shared/progress';
import type { AppState, Entry, Resolution } from '../../shared/types';
import { messageOf } from '../api';
import { LogSheet } from '../components/LogSheet';
import { PaceTrack, WeekDots } from '../components/Progress';
import { ReminderPrompt } from '../components/ReminderSettings';
import { CategoryMark, Header, Icon, Link } from '../components/ui';
import { Cheers } from './Friends';
import { inWeek } from './WeeklyReview';
import { change, putEntry, removeEntries, showToast, useStore } from '../store';

export function Today({ data, today }: { data: AppState; today: string }) {
  const { waiting } = useStore();
  const current = data.resolutions.filter((r) => !r.archived && today <= r.endDate);
  // The focus chosen when the previous week was reviewed is for this week.
  const focus = data.reviews.find((r) => r.weekStart === addDays(weekStart(today), -7))?.focus;
  const lastReview = reviewWeek(today);
  const askReview =
    [6, 0, 1].includes(weekday(today)) && // Sunday to Tuesday
    inWeek(data, lastReview).length > 0 &&
    !data.reviews.some((r) => r.weekStart === lastReview);

  return (
    <>
      <Header
        title={formatDate(today, { weekday: 'long', month: 'long', day: 'numeric' })}
        action={current.length > 0 && <Link to="/new" className="icon-button"><Icon name="plus" /><span className="sr-only">Add a resolution</span></Link>}
      />
      <YearRuler today={today} />
      {waiting > 0 && (
        <p className="notice">
          {waiting === 1 ? '1 change is' : `${waiting} changes are`} saved on this phone and will sync when you're online.
        </p>
      )}
      <Cheers
        cheers={data.cheers}
        onDismiss={() => void change('POST', '/friends/seen', {}).catch((error: unknown) => showToast({ text: messageOf(error) }))}
      />
      {askReview && (
        <Link to="/review" className="card prompt">
          <Icon name="review" />
          <span><strong>Review your week</strong><br />Two minutes, one focus for the next.</span>
        </Link>
      )}
      {focus && <p className="focus"><span>This week's focus</span>{focus}</p>}
      {current.length === 0 ? (
        <section className="card empty">
          <h2>What do you want to keep up this year?</h2>
          <p>Start with one. You can add more once it feels routine.</p>
          <Link to="/new" className="button primary">Add a resolution</Link>
        </section>
      ) : (
        <ul className="cards">
          {current.map((resolution) => (
            <li key={resolution.id}>
              <ResolutionCard resolution={resolution} entries={data.entries} today={today} />
            </li>
          ))}
        </ul>
      )}
      {current.some((r) => r.reminderTime) && <ReminderPrompt />}
    </>
  );
}

function YearRuler({ today }: { today: string }) {
  const year = today.slice(0, 4);
  const length = daysBetween(`${year}-01-01`, `${year}-12-31`) + 1;
  const day = daysBetween(`${year}-01-01`, today) + 1;
  return (
    <div className="ruler">
      <div className="ruler-ticks" aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => <span key={i} />)}
        <i style={{ left: `${(day / length) * 100}%` }} />
      </div>
      <p>Day {day} of {length}</p>
    </div>
  );
}

function ResolutionCard({ resolution, entries, today }: { resolution: Resolution; entries: Entry[]; today: string }) {
  const [logging, setLogging] = useState(false);
  const state = status(resolution, entries, today);
  const active = isActive(resolution, today);
  const week = resolution.kind === 'weekly' ? weekResult(resolution, entries, weekStart(today)) : null;
  const total = resolution.kind === 'total' ? totalResult(resolution, entries, today) : null;

  return (
    <article className="card resolution">
      <CategoryMark category={resolution.category} />
      <div className="resolution-text">
        <h2><Link to={`/r/${resolution.id}`}>{resolution.title}</Link></h2>
        <p className={`status ${state.tone}`}>{state.text}</p>
      </div>
      {active && <QuickLog resolution={resolution} entries={entries} today={today} />}
      {week && active && <WeekDots {...week} category={resolution.category} today={today} />}
      {total && (
        <div className="total">
          <PaceTrack {...total} category={resolution.category} />
          <p>
            <span><strong>{formatNumber(resolution, total.sum)}</strong> of {formatAmount(resolution, resolution.target)}</span>
            {active && <button type="button" className="text-button" onClick={() => setLogging(true)}>Other amount</button>}
          </p>
        </div>
      )}
      {logging && <LogSheet resolution={resolution} today={today} onClose={() => setLogging(false)} />}
    </article>
  );
}

function QuickLog({ resolution, entries, today }: { resolution: Resolution; entries: Entry[]; today: string }) {
  const logged = loggedOn(resolution, entries, today);

  const log = (): Entry => {
    const entry = { id: crypto.randomUUID(), resolutionId: resolution.id, date: today, amount: resolution.step, note: '' };
    putEntry(entry);
    return entry;
  };

  if (resolution.kind === 'weekly') {
    return (
      <button
        type="button"
        className={`log-button check ${resolution.category}`}
        aria-pressed={logged}
        aria-label={`${resolution.title}: done today`}
        onClick={() => {
          if (!logged) return void log();
          const mine = entries.filter((e) => e.resolutionId === resolution.id && e.date === today);
          removeEntries(mine);
          showToast({ text: "Removed today's log", undo: () => mine.forEach(putEntry) });
        }}
      >
        <Icon name="check" size={28} />
      </button>
    );
  }
  const amount = formatAmount(resolution, resolution.step);
  return (
    <button
      type="button"
      className="log-button"
      aria-label={`${resolution.title}: add ${amount}`}
      onClick={() => {
        const entry = log();
        showToast({ text: `Added ${amount}`, undo: () => removeEntries([entry]) });
      }}
    >
      +{formatNumber(resolution, resolution.step)}
    </button>
  );
}
