import type { SqliteConnection } from '../db/Database';

/** Data-access for server-side browser sessions (the express-session store). */
export class SessionRepository {
  constructor(private readonly db: SqliteConnection) {}

  /** The serialised session, or null if it is unknown or has expired. */
  find(sid: string, nowIso: string): string | null {
    const row = this.db
      .prepare('SELECT sess FROM sessions WHERE sid = ? AND expire > ?')
      .get(sid, nowIso) as { sess: string } | undefined;
    return row ? row.sess : null;
  }

  upsert(sid: string, sess: string, expireIso: string): void {
    this.db
      .prepare(
        `INSERT INTO sessions (sid, sess, expire) VALUES (?, ?, ?)
         ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expire = excluded.expire`,
      )
      .run(sid, sess, expireIso);
  }

  /** Pushes a live session's expiry forward without rewriting its contents. */
  touch(sid: string, expireIso: string): void {
    this.db.prepare('UPDATE sessions SET expire = ? WHERE sid = ?').run(expireIso, sid);
  }

  delete(sid: string): void {
    this.db.prepare('DELETE FROM sessions WHERE sid = ?').run(sid);
  }

  /** Removes every expired session; returns how many were dropped. */
  deleteExpired(nowIso: string): number {
    return this.db.prepare('DELETE FROM sessions WHERE expire <= ?').run(nowIso).changes;
  }
}
