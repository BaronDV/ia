import { addDays, localNow, weekday, weekStart, type LocalNow } from '../shared/dates';
import { isActive, minutesPast, status, wantsReminder } from '../shared/progress';
import type { Entry, Resolution } from '../shared/types';
import type { User } from './env';
import { notify, type Message } from './push';
import { toEntry, toResolution, type EntryRow, type ResolutionRow } from './rows';

const SUNDAY = 6;

/** Runs every 15 minutes. `instant` is when the run was due, not when it began. */
export async function sendReminders(db: D1Database, instant: number): Promise<void> {
  const [people, rows] = await db.batch([
    db.prepare('SELECT id, name, time_zone, review_time FROM users WHERE id IN (SELECT user_id FROM push_subscriptions)'),
    db.prepare('SELECT * FROM resolutions WHERE archived_at IS NULL AND user_id IN (SELECT user_id FROM push_subscriptions)'),
  ]);
  for (const user of people!.results as User[]) {
    const mine = (rows!.results as ResolutionRow[]).filter((row) => row.user_id === user.id);
    try {
      await remind(db, user, mine, instant);
    } catch (error) {
      // One person's problem must not stop everyone else's reminders.
      console.error('Reminder failed', error);
    }
  }
}

async function remind(db: D1Database, user: User, rows: ResolutionRow[], instant: number): Promise<void> {
  const now = localNow(user.time_zone, instant);

  // Everything due at the same time goes out as one notification.
  const slots = new Map<string, Resolution[]>();
  for (const row of rows) {
    const past = row.reminder_time && minutesPast(row.reminder_time, now);
    if (past === null || past === '') continue;
    // A time that was already past when it was chosen starts tomorrow.
    if (instant - past * 60_000 < row.reminder_set_at) continue;
    slots.set(row.reminder_time!, [...(slots.get(row.reminder_time!) ?? []), toResolution(row)]);
  }
  if (slots.size) {
    const { results } = await db
      .prepare('SELECT id, resolution_id, date, amount, note FROM entries WHERE user_id = ?')
      .bind(user.id)
      .all<EntryRow>();
    const entries = results.map(toEntry);
    for (const [slot, resolutions] of slots) {
      const due = resolutions.filter((resolution) => wantsReminder(resolution, entries, now));
      if (due.length) await sendOnce(db, user.id, now.date, slot, reminder(due, entries, now));
    }
  }

  if (await reviewIsDue(db, user, rows, now)) {
    await sendOnce(db, user.id, now.date, 'review', {
      title: 'How did your week go?',
      body: 'Take two minutes to look back and pick one focus for next week.',
      url: '/review',
      tag: 'review',
    });
  }
}

export function reminder(due: Resolution[], entries: Entry[], now: LocalNow): Message {
  const [first] = due;
  if (due.length === 1 && first) {
    // Lock screens can be read by anyone nearby, so money stays out of them.
    const { text } = status(first, entries, now.date, first.category !== 'money');
    return { title: first.title, body: text, url: '/', tag: 'reminder' };
  }
  const names = new Intl.ListFormat('en').format(due.map((resolution) => resolution.title));
  return { title: `${due.length} things to log today`, body: names, url: '/', tag: 'reminder' };
}

async function reviewIsDue(db: D1Database, user: User, rows: ResolutionRow[], now: LocalNow): Promise<boolean> {
  if (!user.review_time || weekday(now.date) !== SUNDAY || minutesPast(user.review_time, now) === null) return false;
  if (!rows.some((row) => isActive(toResolution(row), now.date))) return false;
  const done = await db
    .prepare('SELECT 1 FROM reviews WHERE user_id = ? AND week_start = ?')
    .bind(user.id, weekStart(now.date))
    .first();
  return !done;
}

/** Recording comes first: a crash may lose a reminder but never repeats one. */
async function sendOnce(db: D1Database, userId: string, date: string, slot: string, message: Message): Promise<void> {
  const claimed = await db
    .prepare('INSERT OR IGNORE INTO reminder_log (user_id, date, slot) VALUES (?, ?, ?)')
    .bind(userId, date, slot)
    .run();
  if (!claimed.meta.changes) return;
  await notify(db, userId, message);
  await db.prepare('DELETE FROM reminder_log WHERE user_id = ? AND date < ?').bind(userId, addDays(date, -7)).run();
}
