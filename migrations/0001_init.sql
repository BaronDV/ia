-- Dates are the person's own local date, stored as YYYY-MM-DD.
-- Timestamps are milliseconds since 1970 (UTC).

CREATE TABLE config (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  time_zone     TEXT NOT NULL,
  recovery_hash TEXT NOT NULL UNIQUE,
  review_time   TEXT DEFAULT '18:00',
  created_at    INTEGER NOT NULL
);

CREATE TABLE passkeys (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  counter    INTEGER NOT NULL,
  transports TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);
CREATE INDEX passkeys_user ON passkeys(user_id);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE challenges (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('register', 'login')),
  challenge  TEXT NOT NULL,
  user_id    TEXT REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE resolutions (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  category        TEXT NOT NULL CHECK (category IN ('fitness', 'money', 'learning', 'other')),
  kind            TEXT NOT NULL CHECK (kind IN ('weekly', 'total')),
  target          REAL NOT NULL CHECK (target > 0),
  unit            TEXT NOT NULL DEFAULT '',
  step            REAL NOT NULL DEFAULT 1 CHECK (step > 0),
  start_date      TEXT NOT NULL,
  end_date        TEXT NOT NULL,
  why             TEXT NOT NULL DEFAULT '',
  shared          INTEGER NOT NULL DEFAULT 0,
  share_amounts   INTEGER NOT NULL DEFAULT 0,
  reminder_time   TEXT,
  reminder_days   INTEGER NOT NULL DEFAULT 127,
  reminder_set_at INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL,
  archived_at     INTEGER
);
CREATE INDEX resolutions_user ON resolutions(user_id);

CREATE TABLE entries (
  id            TEXT PRIMARY KEY,
  resolution_id TEXT NOT NULL REFERENCES resolutions(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date          TEXT NOT NULL,
  amount        REAL NOT NULL CHECK (amount > 0),
  note          TEXT NOT NULL DEFAULT '',
  created_at    INTEGER NOT NULL
);
CREATE INDEX entries_user_date ON entries(user_id, date);
CREATE INDEX entries_resolution ON entries(resolution_id);

CREATE TABLE reviews (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_start TEXT NOT NULL,
  went_well  TEXT NOT NULL DEFAULT '',
  focus      TEXT NOT NULL DEFAULT '',
  shared     INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, week_start)
);

CREATE TABLE invites (
  code_hash  TEXT PRIMARY KEY,
  inviter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  used_by    TEXT
);
CREATE INDEX invites_inviter ON invites(inviter_id);

-- One row per pair, with the smaller id first.
CREATE TABLE friendships (
  user_a     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_a, user_b),
  CHECK (user_a < user_b)
);
CREATE INDEX friendships_b ON friendships(user_b);

CREATE TABLE cheers (
  id         TEXT PRIMARY KEY,
  from_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('cheer', 'nudge')),
  message    TEXT NOT NULL,
  date       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  seen_at    INTEGER
);
CREATE INDEX cheers_to ON cheers(to_id, seen_at);
-- At most one nudge a day from one person to another.
CREATE UNIQUE INDEX cheers_one_nudge ON cheers(from_id, to_id, date) WHERE kind = 'nudge';

CREATE TABLE push_subscriptions (
  endpoint   TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  origin     TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id);

-- The primary key is what stops a reminder going out twice.
CREATE TABLE reminder_log (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date    TEXT NOT NULL,
  slot    TEXT NOT NULL,
  PRIMARY KEY (user_id, date, slot)
);
