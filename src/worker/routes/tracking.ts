import { Hono } from 'hono';
import { addDays, isDate, isTimeZone, localNow, weekday } from '../../shared/dates';
import type { AppState, Review } from '../../shared/types';
import type { AppEnv } from '../env';
import { body, invalid, notFound, text } from '../http';
import { toEntry, toResolution, type EntryRow, type ResolutionRow } from '../rows';
import { requireUser } from '../session';
import * as validate from '../validate';

const rows = <T>(result: D1Result | undefined): T[] => (result?.results ?? []) as T[];

export const tracking = new Hono<AppEnv>();
tracking.use('*', requireUser);

/** Everything the app shows about you, in one request, so it can work offline. */
tracking.get('/state', async (c) => {
  const { user } = c.var;
  const db = c.env.DB;
  const [resolutions, entries, reviews, cheers, passkeys] = await db.batch([
    db.prepare('SELECT * FROM resolutions WHERE user_id = ? ORDER BY created_at').bind(user.id),
    db.prepare('SELECT id, resolution_id, date, amount, note FROM entries WHERE user_id = ? ORDER BY date, created_at').bind(user.id),
    db.prepare('SELECT week_start, went_well, focus, shared FROM reviews WHERE user_id = ? ORDER BY week_start DESC').bind(user.id),
    db
      .prepare(
        `SELECT ch.id, u.name AS fromName, ch.kind, ch.message
           FROM cheers ch JOIN users u ON u.id = ch.from_id
          WHERE ch.to_id = ? AND ch.seen_at IS NULL ORDER BY ch.created_at DESC LIMIT 10`,
      )
      .bind(user.id),
    db.prepare('SELECT COUNT(*) AS count FROM passkeys WHERE user_id = ?').bind(user.id),
  ]);
  const state: AppState = {
    me: {
      id: user.id,
      name: user.name,
      timeZone: user.time_zone,
      reviewTime: user.review_time,
      passkeys: rows<{ count: number }>(passkeys)[0]!.count,
    },
    resolutions: rows<ResolutionRow>(resolutions).map(toResolution),
    entries: rows<EntryRow>(entries).map(toEntry),
    reviews: rows<{ week_start: string; went_well: string; focus: string; shared: number }>(reviews).map(
      (row): Review => ({ weekStart: row.week_start, wentWell: row.went_well, focus: row.focus, shared: row.shared === 1 }),
    ),
    cheers: rows<AppState['cheers'][number]>(cheers),
  };
  return c.json(state);
});

tracking.patch('/me', async (c) => {
  const { user } = c.var;
  const input = await body(c);
  const name = 'name' in input ? text(input.name, 'Your name', 40, true) : user.name;
  const timeZone = 'timeZone' in input ? input.timeZone : user.time_zone;
  if (!isTimeZone(timeZone)) throw invalid('That time zone was not recognised.');
  const reviewTime = 'reviewTime' in input ? validate.reminderTime(input.reviewTime) : user.review_time;
  await c.env.DB.prepare('UPDATE users SET name = ?, time_zone = ?, review_time = ? WHERE id = ?')
    .bind(name, timeZone, reviewTime, user.id)
    .run();
  return c.json({ ok: true });
});

// Resolutions ---------------------------------------------------------------

tracking.post('/resolutions', async (c) => {
  const r = validate.resolution(await body(c));
  const id = crypto.randomUUID();
  const now = Date.now();
  const created = await c.env.DB.prepare(
    `INSERT INTO resolutions (id, user_id, title, category, kind, target, unit, step, start_date, end_date, why,
                              shared, share_amounts, reminder_time, reminder_days, reminder_set_at, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE (SELECT COUNT(*) FROM resolutions WHERE user_id = ?) < 50`,
  )
    .bind(
      id, c.var.user.id, r.title, r.category, r.kind, r.target, r.unit, r.step, r.startDate, r.endDate, r.why,
      Number(r.shared), Number(r.shareAmounts), r.reminderTime, r.reminderDays, now, now, c.var.user.id,
    )
    .run();
  if (!created.meta.changes) throw invalid('You have reached 50 resolutions. Delete one to add another.');
  return c.json({ id }, 201);
});

tracking.put('/resolutions/:id', async (c) => {
  const input = await body(c);
  const r = validate.resolution(input);
  // The kind is matched and never updated: past entries mean different things
  // for a habit and a total.
  const updated = await c.env.DB.prepare(
    `UPDATE resolutions
        SET title = ?, category = ?, target = ?, unit = ?, step = ?, start_date = ?, end_date = ?, why = ?,
            shared = ?, share_amounts = ?,
            reminder_set_at = CASE WHEN reminder_time IS ? THEN reminder_set_at ELSE ? END,
            reminder_time = ?, reminder_days = ?,
            archived_at = CASE WHEN ? THEN COALESCE(archived_at, ?) ELSE NULL END
      WHERE id = ? AND user_id = ? AND kind = ?`,
  )
    .bind(
      r.title, r.category, r.target, r.unit, r.step, r.startDate, r.endDate, r.why,
      Number(r.shared), Number(r.shareAmounts),
      r.reminderTime, Date.now(), r.reminderTime, r.reminderDays,
      Number(validate.flag(input.archived)), Date.now(),
      c.req.param('id'), c.var.user.id, r.kind,
    )
    .run();
  if (!updated.meta.changes) throw notFound('resolution');
  return c.json({ ok: true });
});

tracking.delete('/resolutions/:id', async (c) => {
  const deleted = await c.env.DB.prepare('DELETE FROM resolutions WHERE id = ? AND user_id = ?')
    .bind(c.req.param('id'), c.var.user.id)
    .run();
  if (!deleted.meta.changes) throw notFound('resolution');
  return c.json({ ok: true });
});

// Entries -------------------------------------------------------------------

/**
 * The phone picks the id, so sending the same entry again after a dropped
 * connection replaces it instead of counting it twice.
 */
tracking.put('/entries/:id', async (c) => {
  const { user } = c.var;
  const id = c.req.param('id');
  if (!/^[0-9a-f-]{36}$/.test(id)) throw invalid('That entry is not valid.');
  const input = await body(c);
  if (!isDate(input.date)) throw invalid('Choose a date.');
  // One day of leeway, for a phone that is ahead of the saved time zone.
  if (input.date > addDays(localNow(user.time_zone, Date.now()).date, 1)) {
    throw invalid("You can't log a day that hasn't happened yet.");
  }
  const saved = await c.env.DB.prepare(
    `INSERT INTO entries (id, resolution_id, user_id, date, amount, note, created_at)
     SELECT ?, id, user_id, ?, ?, ?, ? FROM resolutions WHERE id = ? AND user_id = ?
     ON CONFLICT (id) DO UPDATE SET date = excluded.date, amount = excluded.amount, note = excluded.note
      WHERE entries.user_id = excluded.user_id AND entries.resolution_id = excluded.resolution_id`,
  )
    .bind(
      id, input.date, validate.amount(input.amount, 'The amount'), text(input.note, 'The note', 200),
      Date.now(), String(input.resolutionId), user.id,
    )
    .run();
  if (!saved.meta.changes) throw notFound('resolution');
  return c.json({ ok: true });
});

/** Succeeds even when it is already gone, so an offline undo can be retried. */
tracking.delete('/entries/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM entries WHERE id = ? AND user_id = ?')
    .bind(c.req.param('id'), c.var.user.id)
    .run();
  return c.json({ ok: true });
});

// Weekly reviews ------------------------------------------------------------

tracking.put('/reviews/:week', async (c) => {
  const { user } = c.var;
  const week = c.req.param('week');
  const input = await body(c);
  if (!isDate(week) || weekday(week) !== 0) throw invalid('That week is not valid.');
  if (week > addDays(localNow(user.time_zone, Date.now()).date, 1)) throw invalid("That week hasn't happened yet.");
  await c.env.DB.prepare(
    `INSERT INTO reviews (user_id, week_start, went_well, focus, shared, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, week_start) DO UPDATE SET went_well = excluded.went_well, focus = excluded.focus, shared = excluded.shared`,
  )
    .bind(
      user.id, week, text(input.wentWell, 'What went well', 500), text(input.focus, 'Your focus', 140),
      Number(validate.flag(input.shared)), Date.now(),
    )
    .run();
  return c.json({ ok: true });
});
