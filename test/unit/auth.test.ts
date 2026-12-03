import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Database } from '../../src/db/Database';
import { UserRepository } from '../../src/repositories/UserRepository';
import { AuthService } from '../../src/services/AuthService';
import { LoginThrottle } from '../../src/services/LoginThrottle';
import { FieldValidationError } from '../../src/utils/errors';
import { memoryDatabase } from '../helpers/fakes';

const PASSWORD = 'correct horse battery staple';

describe('LoginThrottle', () => {
  const options = { maxFailures: 3, windowMs: 60_000, maxTracked: 2 };

  it('locks a username after too many failures and reports when to retry', () => {
    const clock = { now: 0 };
    const throttle = new LoginThrottle(options, () => clock.now);
    for (let i = 0; i < 3; i += 1) {
      assert.equal(throttle.retryAfterSeconds('admin'), 0);
      throttle.recordFailure('admin');
    }
    assert.equal(throttle.retryAfterSeconds('admin'), 60);
    clock.now = 45_000;
    assert.equal(throttle.retryAfterSeconds('admin'), 15);
    assert.equal(throttle.retryAfterSeconds('someone-else'), 0);
  });

  it('unlocks when the window ends', () => {
    const clock = { now: 0 };
    const throttle = new LoginThrottle(options, () => clock.now);
    for (let i = 0; i < 3; i += 1) throttle.recordFailure('admin');
    clock.now = 60_000;
    assert.equal(throttle.retryAfterSeconds('admin'), 0);
  });

  it('treats usernames case-insensitively, so casing cannot dodge the lock', () => {
    const throttle = new LoginThrottle(options, () => 0);
    throttle.recordFailure('Admin');
    throttle.recordFailure('ADMIN ');
    throttle.recordFailure('admin');
    assert.ok(throttle.retryAfterSeconds('aDmIn') > 0);
  });

  it('forgets a username on success', () => {
    const throttle = new LoginThrottle(options, () => 0);
    throttle.recordFailure('admin');
    throttle.recordFailure('admin');
    throttle.reset('admin');
    throttle.recordFailure('admin');
    assert.equal(throttle.retryAfterSeconds('admin'), 0);
  });

  it('bounds its memory by evicting the oldest username', () => {
    const throttle = new LoginThrottle(options, () => 0);
    for (let i = 0; i < 3; i += 1) throttle.recordFailure('first');
    throttle.recordFailure('second');
    throttle.recordFailure('third'); // evicts "first"
    assert.equal(throttle.retryAfterSeconds('first'), 0);
  });
});

describe('AuthService', () => {
  let db: Database;
  let users: UserRepository;
  let auth: AuthService;

  beforeEach(async () => {
    db = memoryDatabase();
    users = new UserRepository(db.connection);
    auth = new AuthService(
      users,
      new LoginThrottle({ maxFailures: 3, windowMs: 60_000, maxTracked: 10 }),
    );
    await auth.ensureInitialAdmin('admin', PASSWORD);
  });
  afterEach(() => db.close());

  it('stores an Argon2id hash, never the password', () => {
    const stored = users.findByUsername('admin')!.passwordHash;
    assert.match(stored, /^\$argon2id\$/);
    assert.ok(!stored.includes(PASSWORD));
  });

  it('only ever creates the first admin', async () => {
    assert.equal(await auth.ensureInitialAdmin('intruder', 'another-password'), false);
    assert.equal(users.count(), 1);
  });

  it('signs in with the right password and records the login', async () => {
    const result = await auth.login('admin', PASSWORD);
    assert.equal(result.status, 'ok');
    assert.ok(result.status === 'ok' && result.user.username === 'admin');
    assert.ok(users.findByUsername('admin')!.lastLoginAt);
  });

  it('gives the same answer for a wrong password and an unknown user', async () => {
    assert.deepEqual(await auth.login('admin', 'wrong'), { status: 'invalid' });
    assert.deepEqual(await auth.login('nobody', PASSWORD), { status: 'invalid' });
  });

  it('throttles a username after repeated failures — even for the right password', async () => {
    for (let i = 0; i < 3; i += 1) await auth.login('admin', 'wrong');
    const result = await auth.login('admin', PASSWORD);
    assert.equal(result.status, 'throttled');
    assert.ok(result.status === 'throttled' && result.retryAfterSeconds > 0);
  });

  it('changes the password only when the current one is right', async () => {
    const id = users.findByUsername('admin')!.id;
    await assert.rejects(
      auth.changePassword(id, 'wrong', 'a-brand-new-password'),
      (err: unknown) => err instanceof FieldValidationError && 'currentPassword' in err.fields,
    );
    await auth.changePassword(id, PASSWORD, 'a-brand-new-password');
    assert.equal((await auth.login('admin', PASSWORD)).status, 'invalid');
    assert.equal((await auth.login('admin', 'a-brand-new-password')).status, 'ok');
  });

  it('invalidates sessions issued before a password change', async () => {
    const login = await auth.login('admin', PASSWORD);
    assert.ok(login.status === 'ok');
    const oldSession = login.user;
    assert.equal(auth.isSessionCurrent(oldSession), true);

    const newSession = await auth.changePassword(oldSession.id, PASSWORD, 'a-brand-new-password');

    assert.equal(auth.isSessionCurrent(oldSession), false);
    assert.equal(auth.isSessionCurrent(newSession), true);
    assert.equal(auth.isSessionCurrent({ id: 999, username: 'ghost' }), false);
    assert.equal(auth.isSessionCurrent({ id: oldSession.id, username: 'admin' }), false);
  });
});
