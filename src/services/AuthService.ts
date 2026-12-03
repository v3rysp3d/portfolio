import crypto from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { SessionUser, User } from '../models/User';
import type { UserRepository } from '../repositories/UserRepository';
import { FieldValidationError } from '../utils/errors';
import type { LoginThrottle } from './LoginThrottle';

export type LoginResult =
  | { status: 'ok'; user: SessionUser }
  | { status: 'invalid' }
  /** Too many recent failures for this username; nothing was checked. */
  | { status: 'throttled'; retryAfterSeconds: number };

/**
 * Authentication and credential management. Passwords are hashed with Argon2id
 * (memory-hard, side-channel resistant). Login verification runs in roughly
 * constant time whether or not the username exists, to avoid leaking which
 * accounts are valid, and repeated failures against one username are throttled
 * regardless of which IP they come from.
 */
export class AuthService {
  /** Cached Argon2id hash of a random value, used to spend equivalent time on
   *  a failed username lookup so timing can't distinguish "no such user". */
  private dummyHash: Promise<string> | null = null;

  constructor(
    private readonly users: UserRepository,
    private readonly throttle: LoginThrottle,
  ) {}

  /** Checks a username/password pair, applying the per-username throttle. */
  async login(username: string, password: string): Promise<LoginResult> {
    const retryAfterSeconds = this.throttle.retryAfterSeconds(username);
    if (retryAfterSeconds > 0) return { status: 'throttled', retryAfterSeconds };

    const user = await this.verifyCredentials(username, password);
    if (!user) {
      this.throttle.recordFailure(username);
      return { status: 'invalid' };
    }
    this.throttle.reset(username);
    this.users.markLogin(user.id);
    return { status: 'ok', user: this.toSessionUser(user) };
  }

  /** Verifies the current password, then sets a new one. Returns the updated session user. */
  async changePassword(
    userId: number,
    currentPassword: string,
    newPassword: string,
  ): Promise<SessionUser> {
    const user = this.users.findById(userId);
    if (!user) throw new FieldValidationError({ _: 'Account not found' });

    const ok = await verify(user.passwordHash, currentPassword).catch(() => false);
    if (!ok) throw new FieldValidationError({ currentPassword: 'Current password is incorrect' });

    const passwordHash = await hash(newPassword);
    this.users.updatePassword(userId, passwordHash);
    return this.toSessionUser({ ...user, passwordHash });
  }

  /**
   * Creates the initial admin if no users exist. Idempotent: a no-op once any
   * account is present. Used by the seed script.
   */
  async ensureInitialAdmin(username: string, password: string): Promise<boolean> {
    if (this.users.count() > 0) return false;
    this.users.create(username, await hash(password));
    return true;
  }

  /**
   * True while a signed-in session still matches the account it was issued
   * for. A session stops being current when the account is deleted or its
   * password changes, so changing the password signs out every other browser.
   */
  isSessionCurrent(sessionUser: SessionUser): boolean {
    const user = this.users.findById(sessionUser.id);
    if (!user) return false;
    return safeEqual(credentialVersion(user.passwordHash), sessionUser.credentialVersion ?? '');
  }

  /** Returns the user on valid credentials, otherwise null. */
  private async verifyCredentials(username: string, password: string): Promise<User | null> {
    const user = this.users.findByUsername(username);
    if (!user) {
      // Spend comparable time verifying against a throwaway hash, then fail.
      await verify(await this.getDummyHash(), password).catch(() => false);
      return null;
    }
    const ok = await verify(user.passwordHash, password).catch(() => false);
    return ok ? user : null;
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= hash(crypto.randomBytes(24).toString('base64url'));
    return this.dummyHash;
  }

  /** Projects a full user down to the minimal data stored in the session. */
  private toSessionUser(user: User): SessionUser {
    return {
      id: user.id,
      username: user.username,
      credentialVersion: credentialVersion(user.passwordHash),
    };
  }
}

/**
 * A short fingerprint of the stored password hash. It changes whenever the
 * password does, and — being a hash of a salted Argon2id hash — reveals nothing
 * useful if a session row leaks.
 */
function credentialVersion(passwordHash: string): string {
  return crypto.createHash('sha256').update(passwordHash).digest('hex').slice(0, 16);
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}
