import type { SqliteConnection } from '../db/Database';
import {
  mapInterviewSessionRow,
  type InterviewSession,
  type InterviewSessionRow,
  type InterviewSessionStatus,
} from '../models/InterviewSession';

export interface NewInterviewSession {
  requestId: number;
  email: string;
  accessTokenHash: string;
  maxTurns: number;
  expiresAt: string; // ISO-8601 UTC
}

/** Data-access for approved interview sessions. */
export class InterviewSessionRepository {
  constructor(private readonly db: SqliteConnection) {}

  create(input: NewInterviewSession): InterviewSession {
    const info = this.db
      .prepare(
        `INSERT INTO interview_sessions
           (request_id, email, access_token_hash, max_turns, expires_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(input.requestId, input.email, input.accessTokenHash, input.maxTurns, input.expiresAt);
    const created = this.findById(Number(info.lastInsertRowid));
    if (!created) throw new Error('Failed to load interview session immediately after insert');
    return created;
  }

  findById(id: number): InterviewSession | null {
    const row = this.db.prepare('SELECT * FROM interview_sessions WHERE id = ?').get(id) as
      InterviewSessionRow | undefined;
    return row ? mapInterviewSessionRow(row) : null;
  }

  findByAccessTokenHash(hash: string): InterviewSession | null {
    const row = this.db
      .prepare('SELECT * FROM interview_sessions WHERE access_token_hash = ?')
      .get(hash) as InterviewSessionRow | undefined;
    return row ? mapInterviewSessionRow(row) : null;
  }

  /**
   * Atomically claims one turn. The cap check and the increment are a single
   * statement, so concurrent requests can never push a session past
   * `max_turns` — SQLite serialises the writes. Returns false when the session
   * is not active or has no turns left.
   */
  reserveTurn(id: number): boolean {
    const info = this.db
      .prepare(
        `UPDATE interview_sessions
            SET turns_used = turns_used + 1, last_active_at = datetime('now')
          WHERE id = ? AND status = 'active' AND turns_used < max_turns`,
      )
      .run(id);
    return info.changes === 1;
  }

  /** Hands back a turn claimed by {@link reserveTurn} (the model call failed). */
  releaseTurn(id: number): void {
    this.db
      .prepare('UPDATE interview_sessions SET turns_used = MAX(turns_used - 1, 0) WHERE id = ?')
      .run(id);
  }

  /** Adds a completed turn's token usage to the session totals. */
  addUsage(id: number, inputTokens: number, outputTokens: number): void {
    this.db
      .prepare(
        `UPDATE interview_sessions
            SET input_tokens = input_tokens + ?, output_tokens = output_tokens + ?
          WHERE id = ?`,
      )
      .run(inputTokens, outputTokens, id);
  }

  delete(id: number): void {
    this.db.prepare('DELETE FROM interview_sessions WHERE id = ?').run(id);
  }

  updateStatus(id: number, status: InterviewSessionStatus): void {
    this.db.prepare('UPDATE interview_sessions SET status = ? WHERE id = ?').run(status, id);
  }

  /** Most recent sessions first — for the admin panel. */
  findRecent(limit = 100): InterviewSession[] {
    const rows = this.db
      .prepare('SELECT * FROM interview_sessions ORDER BY id DESC LIMIT ?')
      .all(limit) as InterviewSessionRow[];
    return rows.map(mapInterviewSessionRow);
  }
}
