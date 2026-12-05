import { systemClock, type Clock } from '../utils/clock';

export interface LoginThrottleOptions {
  /** Failures allowed per username inside one window. */
  maxFailures: number;
  windowMs: number;
  /** Upper bound on tracked usernames, so junk usernames cannot grow memory. */
  maxTracked: number;
}

export const DEFAULT_LOGIN_THROTTLE: LoginThrottleOptions = {
  maxFailures: 10,
  windowMs: 15 * 60_000,
  maxTracked: 5_000,
};

interface Entry {
  failures: number;
  windowStartedAt: number;
}

/**
 * Per-username brute-force throttle. The per-IP rate limiter stops one client
 * hammering the login form; this stops a guess-the-password attack that is
 * spread across many IPs, by counting failures against the account instead.
 *
 * It is a fixed window, held in memory: after `maxFailures` wrong passwords
 * for a username, further attempts are refused until the window ends. The
 * trade-off is deliberate — an attacker who knows the username can lock the
 * owner out for up to one window, which is far cheaper than a guessed
 * password. State resets on restart, which only ever helps the legitimate user.
 */
export class LoginThrottle {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly opts: LoginThrottleOptions = DEFAULT_LOGIN_THROTTLE,
    private readonly now: Clock = systemClock,
  ) {}

  /** Seconds until this username may try again; 0 when it is not throttled. */
  retryAfterSeconds(username: string): number {
    const entry = this.current(username);
    if (!entry || entry.failures < this.opts.maxFailures) return 0;
    return Math.ceil((entry.windowStartedAt + this.opts.windowMs - this.now()) / 1000);
  }

  recordFailure(username: string): void {
    const key = normalise(username);
    const entry = this.current(username);
    if (entry) {
      entry.failures += 1;
      return;
    }
    if (this.entries.size >= this.opts.maxTracked) this.evictOldest();
    this.entries.set(key, { failures: 1, windowStartedAt: this.now() });
  }

  reset(username: string): void {
    this.entries.delete(normalise(username));
  }

  /** The live entry for a username, dropping it first if its window has ended. */
  private current(username: string): Entry | undefined {
    const key = normalise(username);
    const entry = this.entries.get(key);
    if (entry && this.now() - entry.windowStartedAt >= this.opts.windowMs) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  /** Map iteration is insertion-ordered, so the first key is the oldest. */
  private evictOldest(): void {
    const oldest = this.entries.keys().next();
    if (!oldest.done) this.entries.delete(oldest.value);
  }
}

function normalise(username: string): string {
  return username.trim().toLowerCase();
}
