import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ProfileRepository } from '../../src/repositories/ProfileRepository';
import { ProjectRepository } from '../../src/repositories/ProjectRepository';
import { startTestApp, type TestApp } from '../helpers/testApp';

const XSS = '<script>alert("xss")</script>';

describe('public site', () => {
  let t: TestApp;

  before(async () => {
    t = await startTestApp();
    const conn = t.app.database.connection;
    new ProfileRepository(conn).upsert({
      name: 'Ada Example',
      headline: 'Engineer',
      location: 'Auckland',
      email: 'ada@example.com',
      bio: `First paragraph.\n\n${XSS}`,
      githubUrl: 'https://github.com/ada',
      linkedinUrl: null,
      websiteUrl: null,
      resumeUrl: null,
    });
    const projects = new ProjectRepository(conn);
    const base = {
      description: `Details.\n\n${XSS}`,
      role: null,
      period: null,
      techStack: ['Rust', XSS],
      category: null,
      repoUrl: null,
      demoUrl: null,
      imageUrl: null,
      sortOrder: 1,
    };
    projects.create({
      ...base,
      slug: 'shown',
      title: `Shown ${XSS}`,
      summary: 'A visible project.',
      featured: true,
      visible: true,
    });
    projects.create({
      ...base,
      slug: 'hidden',
      title: 'Hidden project',
      summary: 'Not public.',
      featured: false,
      visible: false,
    });
  });
  after(() => t.close());

  for (const path of [
    '/',
    '/cv',
    '/projects',
    '/projects/shown',
    '/lab',
    '/lab/red-team',
    '/interview',
  ]) {
    it(`GET ${path} renders`, async () => {
      const page = await t.browser().get(path);
      assert.equal(page.status, 200);
      assert.match(page.headers.get('content-type') ?? '', /text\/html/);
      assert.match(page.body, /<title>[^<]+<\/title>/);
      assert.match(page.body, /<main id="main"/);
    });
  }

  it('escapes stored content everywhere it is rendered', async () => {
    for (const path of ['/', '/cv', '/projects', '/projects/shown']) {
      const page = await t.browser().get(path);
      assert.ok(!page.body.includes(XSS), `${path} rendered unescaped markup`);
    }
    const detail = await t.browser().get('/projects/shown');
    assert.ok(detail.body.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
  });

  it('does not set a cookie or create a session for anonymous page views', async () => {
    const countSessions = () =>
      t.app.database.connection.prepare('SELECT COUNT(*) AS n FROM sessions').get() as {
        n: number;
      };
    const before = countSessions().n;
    for (const path of ['/', '/cv', '/projects', '/lab', '/nope']) {
      const page = await t.browser().get(path);
      assert.equal(page.headers.get('set-cookie'), null, `${path} set a cookie`);
    }
    assert.equal(countSessions().n, before);
  });

  it('hides non-visible projects from the public, the sitemap and the index', async () => {
    const browser = t.browser();
    assert.equal((await browser.get('/projects/hidden')).status, 404);
    assert.ok(!(await browser.get('/projects')).body.includes('Hidden project'));
    assert.ok(!(await browser.get('/sitemap.xml')).body.includes('/projects/hidden'));
  });

  it('lets a signed-in admin preview a hidden project, marked noindex', async () => {
    const admin = await t.adminBrowser();
    const page = await admin.get('/projects/hidden');
    assert.equal(page.status, 200);
    assert.match(page.body, /<meta name="robots" content="noindex, nofollow"/);
  });

  it('renders a 404 page for unknown routes and slugs', async () => {
    for (const path of ['/nope', '/projects/does-not-exist', '/admin/../etc/passwd']) {
      const page = await t.browser().get(path);
      assert.equal(page.status, 404, path);
    }
    const page = await t.browser().get('/nope');
    assert.match(page.body, /Page not found/);
    assert.match(page.body, /noindex/);
  });

  it('emits absolute canonical, Open Graph and Twitter metadata', async () => {
    const page = await t.browser().get('/cv');
    assert.match(page.body, /<link rel="canonical" href="http:\/\/site\.test\/cv"/);
    assert.match(page.body, /property="og:image" content="http:\/\/site\.test\/og\.png"/);
    assert.match(page.body, /property="og:type" content="profile"/);
    assert.match(page.body, /name="twitter:card" content="summary_large_image"/);
    assert.match(page.body, /<script type="application\/ld\+json">\{/);
  });

  it('serves robots.txt and a sitemap of public pages only', async () => {
    const robots = await t.browser().get('/robots.txt');
    assert.match(robots.body, /Disallow: \/admin/);
    assert.match(robots.body, /Sitemap: http:\/\/site\.test\/sitemap\.xml/);

    const sitemap = await t.browser().get('/sitemap.xml');
    assert.match(sitemap.headers.get('content-type') ?? '', /xml/);
    assert.match(sitemap.body, /<loc>http:\/\/site\.test\/projects\/shown<\/loc>/);
    assert.ok(!sitemap.body.includes('/admin'));
    assert.ok(!sitemap.body.includes('/interview/chat'));
  });

  it('filters the red-team log server-side and ignores unknown filters', async () => {
    const filtered = await t.browser().get('/lab/red-team?category=pii&sort=oldest');
    assert.equal(filtered.status, 200);
    const bogus = await t.browser().get('/lab/red-team?category=%3Cscript%3E');
    assert.equal(bogus.status, 200);
    assert.ok(!bogus.body.includes('<script>alert'));
  });

  it('answers the health check without a session, cache or rate limit', async () => {
    const page = await t.browser().get('/healthz');
    assert.equal(page.status, 200);
    assert.deepEqual(JSON.parse(page.body), { status: 'ok' });
    assert.equal(page.headers.get('cache-control'), 'no-store');
    assert.equal(page.headers.get('set-cookie'), null);
    assert.equal(page.headers.get('ratelimit'), null);
  });
});

describe('with /lab disabled', () => {
  let t: TestApp;
  before(async () => {
    t = await startTestApp({ env: { LAB_ENABLED: 'false' } });
  });
  after(() => t.close());

  it('removes the lab routes, the sitemap entries and the proof strip', async () => {
    assert.equal((await t.browser().get('/lab')).status, 404);
    assert.equal((await t.browser().get('/lab/red-team')).status, 404);
    assert.ok(!(await t.browser().get('/sitemap.xml')).body.includes('/lab'));
    assert.equal((await t.browser().get('/')).status, 200);
    assert.equal((await t.browser().get('/interview')).status, 200);
  });
});
