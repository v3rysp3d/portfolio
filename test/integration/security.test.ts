import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ADMIN, startTestApp, type TestApp } from '../helpers/testApp';

describe('security headers', () => {
  let t: TestApp;
  before(async () => {
    t = await startTestApp();
  });
  after(() => t.close());

  it('sends a strict, same-origin Content-Security-Policy', async () => {
    const csp = (await t.browser().get('/')).headers.get('content-security-policy') ?? '';
    for (const directive of [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      "base-uri 'self'",
    ]) {
      assert.ok(csp.includes(directive), `missing: ${directive}`);
    }
    assert.ok(!csp.includes('unsafe-inline'));
    assert.ok(!csp.includes('unsafe-eval'));
  });

  it('sends the standard hardening headers and hides the framework', async () => {
    const { headers } = await t.browser().get('/');
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headers.get('x-frame-options'), 'DENY');
    assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.match(headers.get('permissions-policy') ?? '', /camera=\(\)/);
    assert.equal(headers.get('x-powered-by'), null);
  });

  it('has no inline scripts, inline styles or inline handlers for the CSP to block', async () => {
    const browser = await t.adminBrowser();
    const pages = ['/', '/cv', '/projects', '/lab', '/lab/red-team', '/interview', '/admin'];
    for (const path of [...pages, '/admin/projects/new', '/admin/interviews', '/admin/account']) {
      const { body, status } = await browser.get(path);
      assert.equal(status, 200, path);
      const inlineScripts = [...body.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>/g)].filter(
        (m) => !m[1].includes('application/ld+json'),
      );
      assert.equal(inlineScripts.length, 0, `${path} has an inline <script>`);
      assert.ok(!/<style[\s>]/.test(body), `${path} has an inline <style>`);
      assert.ok(!/\sstyle="/.test(body), `${path} has a style attribute`);
      assert.ok(!/\son[a-z]+="/.test(body), `${path} has an inline event handler`);
    }
  });

  it('marks admin and login responses as uncacheable', async () => {
    const browser = await t.adminBrowser();
    assert.equal((await browser.get('/admin')).headers.get('cache-control'), 'no-store');
    assert.equal((await t.browser().get('/admin/login')).headers.get('cache-control'), 'no-store');
  });

  it('rejects oversized request bodies with 413', async () => {
    const page = await t.browser().post('/admin/login', { username: 'x'.repeat(200_000) });
    assert.equal(page.status, 413);
  });
});

describe('CSRF protection', () => {
  let t: TestApp;
  before(async () => {
    t = await startTestApp();
  });
  after(() => t.close());

  it('rejects a state-changing request with no token', async () => {
    const page = await t.browser().post('/admin/login', { ...ADMIN });
    assert.equal(page.status, 403);
    assert.match(page.body, /CSRF/);
  });

  it('rejects a token minted for a different session', async () => {
    const victim = t.browser();
    const attacker = t.browser();
    await victim.get('/admin/login');
    const foreignToken = await attacker.csrfToken('/admin/login');
    const page = await victim.post('/admin/login', { _csrf: foreignToken, ...ADMIN });
    assert.equal(page.status, 403);
  });

  it('protects authenticated admin actions too', async () => {
    const admin = await t.adminBrowser();
    const page = await admin.post('/admin/skills', { name: 'Forged', category: 'X' });
    assert.equal(page.status, 403);
    assert.ok(!(await admin.get('/admin/skills')).body.includes('Forged'));
  });

  it('accepts the token from the X-CSRF-Token header', async () => {
    const admin = await t.adminBrowser();
    const token = await admin.csrfToken('/admin/skills/new');
    const page = await admin.post(
      '/admin/skills',
      { name: 'HeaderSkill', category: 'X' },
      { 'x-csrf-token': token },
    );
    assert.equal(page.status, 302);
  });
});

describe('rate limiting', () => {
  it('throttles failed sign-ins per IP, without counting successful ones', async () => {
    const t = await startTestApp({ rateLimits: { login: { windowMs: 60_000, limit: 3 } } });
    try {
      const ok = t.browser();
      for (let i = 0; i < 5; i += 1) {
        const fresh = t.browser();
        assert.equal(
          (await fresh.submit('/admin/login', '/admin/login', { ...ADMIN })).status,
          302,
        );
      }
      const statuses: number[] = [];
      for (let i = 0; i < 5; i += 1) {
        const page = await ok.submit('/admin/login', '/admin/login', {
          username: `user${i}`,
          password: 'wrong',
        });
        statuses.push(page.status);
      }
      assert.deepEqual(statuses, [401, 401, 401, 429, 429]);
    } finally {
      await t.close();
    }
  });

  it('throttles interview access requests per IP', async () => {
    const t = await startTestApp({
      rateLimits: { interviewRequest: { windowMs: 60_000, limit: 2 } },
    });
    try {
      const browser = t.browser();
      const statuses: number[] = [];
      for (let i = 0; i < 3; i += 1) {
        const page = await browser.submit('/interview', '/interview/request', {
          email: `visitor${i}@example.com`,
        });
        statuses.push(page.status);
      }
      assert.deepEqual(statuses, [200, 200, 429]);
      assert.equal(t.email.sent.length, 2);
    } finally {
      await t.close();
    }
  });

  it('applies the general limiter to pages but never to static assets', async () => {
    const t = await startTestApp({ rateLimits: { general: { windowMs: 60_000, limit: 2 } } });
    try {
      const browser = t.browser();
      for (let i = 0; i < 5; i += 1) {
        assert.equal((await browser.get('/favicon.svg')).status, 200);
      }
      assert.equal((await browser.get('/')).status, 200);
      assert.equal((await browser.get('/')).status, 200);
      assert.equal((await browser.get('/')).status, 429);
      assert.equal((await browser.get('/healthz')).status, 200);
    } finally {
      await t.close();
    }
  });
});

describe('behind a TLS-terminating reverse proxy (production settings)', () => {
  let t: TestApp;
  before(async () => {
    t = await startTestApp({
      env: {
        NODE_ENV: 'production',
        SESSION_SECRET: 's'.repeat(48),
        APP_BASE_URL: 'https://site.test',
        TRUST_PROXY: 'true',
      },
    });
  });
  after(() => t.close());

  const viaProxy = { 'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.7' };

  it('issues a Secure, HttpOnly, host-locked session cookie when the proxy says https', async () => {
    const page = await t.browser().get('/admin/login', viaProxy);
    const cookie = page.headers.get('set-cookie') ?? '';
    assert.match(cookie, /^__Host-sid=/);
    assert.match(cookie, /; Secure/);
    assert.match(cookie, /; HttpOnly/);
    assert.match(cookie, /; SameSite=Lax/);
    assert.match(cookie, /; Path=\//);
    assert.ok(!/; Domain=/i.test(cookie));
  });

  it('never sends the session cookie over plain http', async () => {
    const page = await t.browser().get('/admin/login');
    assert.equal(page.headers.get('set-cookie'), null);
  });

  it('enables HSTS and upgrades insecure requests', async () => {
    const { headers } = await t.browser().get('/', viaProxy);
    assert.match(headers.get('strict-transport-security') ?? '', /max-age=15552000/);
    assert.match(headers.get('content-security-policy') ?? '', /upgrade-insecure-requests/);
  });

  it('caches hashed build assets forever', async () => {
    const home = await t.browser().get('/', viaProxy);
    const asset = home.body.match(/href="(\/build\/[^"]+\.css)"/)?.[1];
    assert.ok(asset, 'the page links a built stylesheet');
    const res = await t.browser().get(asset);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control') ?? '', /max-age=31536000, immutable/);
  });

  it('hides internal error details from clients', async () => {
    const page = await t.browser().get('/projects/%E0%A4%A', viaProxy);
    assert.ok(page.status >= 400);
    assert.ok(!/at .*\.(ts|js):\d+/.test(page.body), 'no stack trace in the response');
  });
});
