import session, { type SessionData } from 'express-session';
import type { SessionRepository } from '../repositories/SessionRepository';
import { systemClock, type Clock } from '../utils/clock';

const DAY_MS = 24 * 60 * 60 * 1000;
const SWEEP_INTERVAL_MS = 15 * 60 * 1000;

type Callback<T = void> = (err?: unknown, value?: T) => void;

/**
 * express-session store backed by the app's own SQLite database, so sessions
 * survive restarts without another service to run. Expired rows are ignored on
 * read and swept periodically; the sweep timer is unref'd so it never keeps
 * the process (or a test run) alive.
 */
export class SqliteSessionStore extends session.Store {
  private readonly sweepTimer: NodeJS.Timeout;

  constructor(
    private readonly sessions: SessionRepository,
    private readonly now: Clock = systemClock,
  ) {
    super();
    this.sweepTimer = setInterval(() => this.sweep(), SWEEP_INTERVAL_MS);
    this.sweepTimer.unref();
  }

  override get(sid: string, callback: Callback<SessionData | null>): void {
    this.attempt(callback, () => {
      const raw = this.sessions.find(sid, this.iso(0));
      return raw ? (JSON.parse(raw) as SessionData) : null;
    });
  }

  override set(sid: string, data: SessionData, callback: Callback = noop): void {
    this.attempt(callback, () => {
      this.sessions.upsert(sid, JSON.stringify(data), this.expiry(data));
    });
  }

  override touch(sid: string, data: SessionData, callback: Callback = noop): void {
    this.attempt(callback, () => this.sessions.touch(sid, this.expiry(data)));
  }

  override destroy(sid: string, callback: Callback = noop): void {
    this.attempt(callback, () => this.sessions.delete(sid));
  }

  /** Stops the sweep timer. Call before closing the database. */
  close(): void {
    clearInterval(this.sweepTimer);
  }

  private sweep(): void {
    try {
      this.sessions.deleteExpired(this.iso(0));
    } catch (err) {
      console.error('[session] failed to sweep expired sessions:', err);
    }
  }

  private expiry(data: SessionData): string {
    return this.iso(data.cookie.maxAge ?? DAY_MS);
  }

  private iso(offsetMs: number): string {
    return new Date(this.now() + offsetMs).toISOString();
  }

  /** Runs a synchronous store operation, reporting any failure via the callback. */
  private attempt<T>(callback: Callback<T>, operation: () => T): void {
    let value: T;
    try {
      value = operation();
    } catch (err) {
      callback(err);
      return;
    }
    callback(null, value);
  }
}

function noop(): void {}
