import init from '../../migrations/0001_init.sql';

/**
 * The Worker creates and updates its own tables. Cloudflare's default build
 * token can't edit databases, so a migration step in the deploy would fail.
 * Add new files to the end of this list and never change an applied one.
 */
const MIGRATIONS = [{ name: '0001_init', sql: init }];

const statements = (sql: string): string[] =>
  sql
    .replace(/^\s*--.*$/gm, '')
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);

const applied = async (db: D1Database): Promise<Set<string>> => {
  const { results } = await db.prepare('SELECT name FROM schema_migrations').all<{ name: string }>();
  return new Set(results.map((row) => row.name));
};

// A flag and not a shared promise: Workers can't await another request's I/O.
let ready = false;

export async function ensureSchema(db: D1Database): Promise<void> {
  if (ready) return;
  await db.prepare('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)').run();
  const done = await applied(db);
  for (const { name, sql } of MIGRATIONS) {
    if (done.has(name)) continue;
    try {
      // A batch is one transaction, so a migration applies fully or not at all.
      await db.batch([
        db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').bind(name),
        ...statements(sql).map((statement) => db.prepare(statement)),
      ]);
    } catch (error) {
      // Another request may have applied it at the same moment.
      if (!(await applied(db)).has(name)) throw error;
    }
  }
  ready = true;
}
