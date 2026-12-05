import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ADMIN, startTestApp, type TestApp } from '../helpers/testApp';
import type { Browser } from '../helpers/Browser';

/** Finds the numeric id in the first admin edit link for a resource. */
function firstId(body: string, resource: string): string {
  const match = body.match(new RegExp(`/admin/${resource}/(\\d+)/edit`));
  assert.ok(match, `no ${resource} edit link found`);
  return match[1];
}

describe('admin authentication', () => {
  let t: TestApp;
  before(async () => {
    t = await startTestApp();
  });
  after(() => t.close());

  it('redirects every admin page to the sign-in form when signed out', async () => {
    for (const path of ['/admin', '/admin/projects', '/admin/interviews', '/admin/account']) {
      const page = await t.browser().get(path);
      assert.equal(page.status, 302, path);
      assert.equal(page.location, '/admin/login');
    }
  });

  it('rejects wrong credentials with one generic message', async () => {
    const wrongPassword = await t
      .browser()
      .submit('/admin/login', '/admin/login', { username: ADMIN.username, password: 'nope' });
    const unknownUser = await t
      .browser()
      .submit('/admin/login', '/admin/login', { username: 'ghost', password: 'nope' });
    for (const page of [wrongPassword, unknownUser]) {
      assert.equal(page.status, 401);
      assert.match(page.body, /Invalid username or password\./);
    }
  });

  it('signs in, rotates the session id, and signs out again', async () => {
    const browser = t.browser();
    const before = (await browser.get('/admin/login')).headers.get('set-cookie');
    const token = await browser.csrfToken('/admin/login');
    const login = await browser.post('/admin/login', { _csrf: token, ...ADMIN });
    assert.equal(login.status, 302);
    assert.equal(login.location, '/admin');
    const after = login.headers.get('set-cookie');
    assert.ok(
      after && before && after.split(';')[0] !== before.split(';')[0],
      'session id rotated',
    );

    const dashboard = await browser.get('/admin');
    assert.equal(dashboard.status, 200);
    assert.match(dashboard.body, /Welcome back, admin\./);
    assert.equal((await browser.get('/admin/login')).location, '/admin');

    const logout = await browser.submit('/admin', '/admin/logout', {});
    assert.equal(logout.status, 302);
    assert.equal((await browser.get('/admin')).location, '/admin/login');
  });

  it('locks a username after repeated failures, from any client', async () => {
    const locked = await startTestApp();
    try {
      for (let i = 0; i < 10; i += 1) {
        const page = await locked
          .browser()
          .submit('/admin/login', '/admin/login', { username: ADMIN.username, password: 'x' });
        assert.equal(page.status, 401);
      }
      const page = await locked.browser().submit('/admin/login', '/admin/login', { ...ADMIN });
      assert.equal(page.status, 429);
      assert.ok(Number(page.headers.get('retry-after')) > 0);
    } finally {
      await locked.close();
    }
  });

  it('signs out every other session when the password changes', async () => {
    const fresh = await startTestApp();
    try {
      const laptop = await fresh.adminBrowser();
      const phone = await fresh.adminBrowser();
      const newPassword = 'a-completely-new-password';

      const wrong = await laptop.submit('/admin/account', '/admin/account/password', {
        currentPassword: 'not-it',
        newPassword,
        confirmPassword: newPassword,
      });
      assert.equal(wrong.status, 422);
      assert.match(wrong.body, /Current password is incorrect/);

      const changed = await laptop.submit('/admin/account', '/admin/account/password', {
        currentPassword: ADMIN.password,
        newPassword,
        confirmPassword: newPassword,
      });
      assert.equal(changed.status, 302);

      assert.equal((await laptop.get('/admin')).status, 200, 'this browser stays signed in');
      assert.equal((await phone.get('/admin')).location, '/admin/login', 'the other is signed out');

      const relogin = await fresh.browser().submit('/admin/login', '/admin/login', {
        username: ADMIN.username,
        password: newPassword,
      });
      assert.equal(relogin.status, 302);
    } finally {
      await fresh.close();
    }
  });
});

describe('admin content management', () => {
  let t: TestApp;
  let admin: Browser;
  before(async () => {
    t = await startTestApp();
    admin = await t.adminBrowser();
  });
  after(() => t.close());

  it('creates, edits, hides and deletes a project', async () => {
    const created = await admin.submit('/admin/projects/new', '/admin/projects', {
      title: 'Test Project',
      summary: 'Made by the test suite.',
      description: 'Line one.\n\nLine two.',
      techStack: 'Node, SQLite',
      repoUrl: 'https://example.com/repo',
      visible: 'on',
      featured: 'on',
      sortOrder: '1',
    });
    assert.equal(created.status, 302);
    assert.equal(created.location, '/admin/projects');

    const list = await admin.get('/admin/projects');
    assert.match(list.body, /Project “Test Project” created\./);
    const id = firstId(list.body, 'projects');

    const publicPage = await t.browser().get('/projects/test-project');
    assert.equal(publicPage.status, 200);
    assert.match(publicPage.body, /<p>Line one\.<\/p>\s*<p>Line two\.<\/p>/);
    assert.match((await t.browser().get('/')).body, /Test Project/);

    const editForm = await admin.get(`/admin/projects/${id}/edit`);
    assert.match(editForm.body, /value="Test Project"/);

    const hidden = await admin.submit(`/admin/projects/${id}/edit`, `/admin/projects/${id}`, {
      title: 'Renamed Project',
      summary: 'Now hidden.',
      slug: 'test-project',
    });
    assert.equal(hidden.status, 302);
    assert.equal((await t.browser().get('/projects/test-project')).status, 404);
    assert.equal((await admin.get('/projects/test-project')).status, 200);

    const deleted = await admin.submit('/admin/projects', `/admin/projects/${id}/delete`, {});
    assert.equal(deleted.status, 302);
    assert.equal((await admin.get(`/admin/projects/${id}/edit`)).status, 404);
  });

  it('re-renders the form with errors and the submitted values on bad input', async () => {
    const page = await admin.submit('/admin/projects/new', '/admin/projects', {
      title: '',
      summary: 'Kept summary',
      repoUrl: 'javascript:alert(1)',
    });
    assert.equal(page.status, 422);
    assert.match(page.body, /Title is required/);
    assert.match(page.body, /Must be a valid http or https URL/);
    assert.match(page.body, /Kept summary/);
  });

  it('reports a duplicate slug as a field error', async () => {
    const form = { title: 'Dup', summary: 'S', slug: 'dup-slug', visible: 'on' };
    assert.equal((await admin.submit('/admin/projects/new', '/admin/projects', form)).status, 302);
    const second = await admin.submit('/admin/projects/new', '/admin/projects', form);
    assert.equal(second.status, 422);
    assert.match(second.body, /This slug is already in use/);
  });

  it('manages the experience timeline', async () => {
    const created = await admin.submit('/admin/experience/new', '/admin/experience', {
      kind: 'work',
      company: 'Acme Ltd',
      role: 'Engineer',
      startDate: 'Jan 2024',
      summary: 'Built things.',
    });
    assert.equal(created.status, 302);
    assert.match((await t.browser().get('/cv')).body, /Acme Ltd/);

    const id = firstId((await admin.get('/admin/experience')).body, 'experience');
    const invalid = await admin.submit(`/admin/experience/${id}/edit`, `/admin/experience/${id}`, {
      company: '',
      role: 'Engineer',
    });
    assert.equal(invalid.status, 422);
    assert.match(invalid.body, /Organisation is required/);

    await admin.submit(`/admin/experience/${id}/edit`, `/admin/experience/${id}`, {
      kind: 'work',
      company: 'Acme Renamed',
      role: 'Senior Engineer',
    });
    assert.match((await t.browser().get('/cv')).body, /Acme Renamed/);

    await admin.submit('/admin/experience', `/admin/experience/${id}/delete`, {});
    assert.ok(!(await t.browser().get('/cv')).body.includes('Acme Renamed'));
  });

  it('manages skills', async () => {
    const created = await admin.submit('/admin/skills/new', '/admin/skills', {
      name: 'Zig',
      category: 'Languages',
    });
    assert.equal(created.status, 302);
    const list = await admin.get('/admin/skills');
    assert.match(list.body, /Zig/);
    const id = firstId(list.body, 'skills');

    await admin.submit(`/admin/skills/${id}/edit`, `/admin/skills/${id}`, {
      name: 'Zig 0.13',
      category: 'Languages',
    });
    assert.match((await t.browser().get('/cv')).body, /Zig 0\.13/);

    await admin.submit('/admin/skills', `/admin/skills/${id}/delete`, {});
    assert.ok(!(await admin.get('/admin/skills')).body.includes('Zig 0.13'));
  });

  it('updates the profile shown across the site', async () => {
    const invalid = await admin.submit('/admin/profile', '/admin/profile', {
      name: 'Ada Example',
      headline: 'Engineer',
      email: 'not-an-email',
      githubUrl: 'ftp://example.com',
    });
    assert.equal(invalid.status, 422);
    assert.match(invalid.body, /Must be a valid email/);

    const saved = await admin.submit('/admin/profile', '/admin/profile', {
      name: 'Ada Example',
      headline: 'Staff Engineer',
      email: 'ada@example.com',
      bio: 'Hello.',
    });
    assert.equal(saved.status, 302);
    const home = await t.browser().get('/');
    assert.match(home.body, /<title>Ada Example — Staff Engineer<\/title>/);
  });

  it('answers 404 for missing or malformed ids', async () => {
    for (const path of [
      '/admin/projects/99999/edit',
      '/admin/skills/abc/edit',
      '/admin/interviews/0',
    ]) {
      assert.equal((await admin.get(path)).status, 404, path);
    }
  });
});
