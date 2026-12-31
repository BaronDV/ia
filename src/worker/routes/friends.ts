import { Hono } from 'hono';
import { localNow } from '../../shared/dates';
import type { Friend } from '../../shared/types';
import { friendReviewSince, friendView } from '../access';
import { hash, normalizeCode, randomCode } from '../crypto';
import type { AppEnv, User } from '../env';
import { ApiError, body, invalid, notFound, text } from '../http';
import { notify } from '../push';
import { toEntry, toResolution, type EntryRow, type ResolutionRow } from '../rows';
import { requireUser } from '../session';

const INVITE_LIFETIME = 7 * 86_400_000;
const MAX_FRIENDS = 10;
const CHEERS_A_DAY = 20;

const badInvite = () => new ApiError(403, 'code', "That invite code didn't work. It may have been used or expired.");

/** Statements that use up an invite and connect the two people, in order. */
export function acceptInvite(db: D1Database, codeHash: string, userId: string): D1PreparedStatement[] {
  const now = Date.now();
  return [
    db
      .prepare(
        `UPDATE invites SET used_by = ? WHERE code_hash = ? AND used_by IS NULL AND expires_at > ? AND inviter_id <> ?
            AND EXISTS (SELECT 1 FROM users WHERE id = ?)`,
      )
      .bind(userId, codeHash, now, userId, userId),
    db
      .prepare(
        `INSERT OR IGNORE INTO friendships (user_a, user_b, created_at)
         SELECT MIN(inviter_id, ?), MAX(inviter_id, ?), ? FROM invites WHERE code_hash = ? AND used_by = ?`,
      )
      .bind(userId, userId, now, codeHash, userId),
  ];
}

export const friends = new Hono<AppEnv>();
friends.use('*', requireUser);

/** The friend, or an error when the two aren't connected. */
async function friendOf(db: D1Database, userId: string, friendId: string): Promise<User> {
  const friend = await db
    .prepare(
      `SELECT id, name, time_zone, review_time FROM users
        WHERE id = ? AND EXISTS (SELECT 1 FROM friendships WHERE user_a = MIN(?, ?) AND user_b = MAX(?, ?))`,
    )
    .bind(friendId, userId, friendId, userId, friendId)
    .first<User>();
  if (!friend) throw notFound('friend');
  return friend;
}

friends.get('/', async (c) => {
  const { user } = c.var;
  const db = c.env.DB;
  const { results: people } = await db
    .prepare(
      `SELECT u.id, u.name, u.time_zone, u.review_time FROM friendships f
         JOIN users u ON u.id = CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END
        WHERE f.user_a = ? OR f.user_b = ? ORDER BY f.created_at`,
    )
    .bind(user.id, user.id, user.id)
    .all<User>();

  const list = await Promise.all(
    people.map(async (person): Promise<Friend> => {
      // Their day, not yours: they may be in another time zone.
      const today = localNow(person.time_zone, Date.now()).date;
      const [resolutions, entries, review, nudge] = await db.batch([
        db.prepare('SELECT * FROM resolutions WHERE user_id = ? AND shared = 1 AND archived_at IS NULL ORDER BY created_at').bind(person.id),
        db
          .prepare(
            `SELECT e.id, e.resolution_id, e.date, e.amount, '' AS note FROM entries e
               JOIN resolutions r ON r.id = e.resolution_id WHERE r.user_id = ? AND r.shared = 1 AND r.archived_at IS NULL`,
          )
          .bind(person.id),
        db
          .prepare('SELECT week_start, went_well, focus FROM reviews WHERE user_id = ? AND shared = 1 AND week_start >= ? ORDER BY week_start DESC LIMIT 1')
          .bind(person.id, friendReviewSince(today)),
        db.prepare("SELECT 1 FROM cheers WHERE from_id = ? AND to_id = ? AND date = ? AND kind = 'nudge'").bind(user.id, person.id, today),
      ]);
      const [latest] = review!.results as { week_start: string; went_well: string; focus: string }[];
      return {
        id: person.id,
        name: person.name,
        resolutions: friendView(
          (resolutions!.results as ResolutionRow[]).map(toResolution),
          (entries!.results as EntryRow[]).map(toEntry),
          today,
        ),
        review: latest ? { weekStart: latest.week_start, wentWell: latest.went_well, focus: latest.focus } : null,
        nudgedToday: nudge!.results.length > 0,
      };
    }),
  );
  return c.json({ friends: list });
});

friends.post('/invites', async (c) => {
  const { user } = c.var;
  const code = randomCode(10, 5);
  const now = Date.now();
  await c.env.DB.batch([
    // One open invite at a time, so an old message can't be used later.
    c.env.DB.prepare('DELETE FROM invites WHERE expires_at < ? OR (inviter_id = ? AND used_by IS NULL)').bind(now, user.id),
    c.env.DB.prepare('INSERT INTO invites (code_hash, inviter_id, expires_at) VALUES (?, ?, ?)').bind(
      await hash(normalizeCode(code)), user.id, now + INVITE_LIFETIME,
    ),
  ]);
  return c.json({ code });
});

/** For people who already have an account. New ones use the code to sign up. */
friends.post('/accept', async (c) => {
  const input = await body(c);
  const code = normalizeCode(text(input.code, 'The invite code', 100, true));
  const { count } = (await c.env.DB.prepare('SELECT COUNT(*) AS count FROM friendships WHERE user_a = ? OR user_b = ?')
    .bind(c.var.user.id, c.var.user.id)
    .first<{ count: number }>())!;
  if (count >= MAX_FRIENDS) throw invalid(`You can have up to ${MAX_FRIENDS} friends.`);
  const [used] = await c.env.DB.batch(acceptInvite(c.env.DB, await hash(code), c.var.user.id));
  if (!used!.meta.changes) throw badInvite();
  return c.json({ ok: true });
});

friends.delete('/:id', async (c) => {
  const { user } = c.var;
  const friend = await friendOf(c.env.DB, user.id, c.req.param('id'));
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM friendships WHERE user_a = MIN(?, ?) AND user_b = MAX(?, ?)').bind(user.id, friend.id, user.id, friend.id),
    c.env.DB.prepare('DELETE FROM cheers WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)').bind(user.id, friend.id, friend.id, user.id),
  ]);
  return c.json({ ok: true });
});

friends.post('/:id/cheers', async (c) => {
  const { user } = c.var;
  const input = await body(c);
  const kind = input.kind === 'nudge' ? 'nudge' : 'cheer';
  const message = text(input.message, 'The message', 140, true);
  const friend = await friendOf(c.env.DB, user.id, c.req.param('id'));
  const { date } = localNow(friend.time_zone, Date.now());

  // The unique index allows one nudge a day. The count keeps cheers reasonable.
  const saved = await c.env.DB.prepare(
    `INSERT OR IGNORE INTO cheers (id, from_id, to_id, kind, message, date, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM cheers WHERE from_id = ? AND to_id = ? AND date = ?) < ?`,
  )
    .bind(crypto.randomUUID(), user.id, friend.id, kind, message, date, Date.now(), user.id, friend.id, date, CHEERS_A_DAY)
    .run();
  if (!saved.meta.changes) {
    throw new ApiError(429, 'limit', kind === 'nudge' ? `You've already nudged ${friend.name} today.` : "That's plenty of cheering for one day.");
  }
  c.executionCtx.waitUntil(
    notify(c.env.DB, friend.id, { title: `${user.name} ${kind === 'nudge' ? 'nudged you' : 'cheered you on'}`, body: message, url: '/', tag: kind }),
  );
  return c.json({ ok: true });
});

/** Marks the messages shown on Today as read. */
friends.post('/seen', async (c) => {
  await c.env.DB.prepare('UPDATE cheers SET seen_at = ? WHERE to_id = ? AND seen_at IS NULL').bind(Date.now(), c.var.user.id).run();
  return c.json({ ok: true });
});
