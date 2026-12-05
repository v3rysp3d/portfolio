import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { applyContentPacks } from '../../src/db/contentPacks';
import { ICT_EXPERIENCE, ICT_PROJECTS, ICT_SKILLS, ICT_WORK_RECORD } from '../../src/db/ictContent';
import { RESUME_PROFILE, RESUME_TIMELINE } from '../../src/db/resumeData';
import { ContentPackRepository } from '../../src/repositories/ContentPackRepository';
import { ExperienceRepository } from '../../src/repositories/ExperienceRepository';
import { ProfileRepository } from '../../src/repositories/ProfileRepository';
import { ProjectRepository } from '../../src/repositories/ProjectRepository';
import { SkillRepository } from '../../src/repositories/SkillRepository';
import { WorkRecordRepository } from '../../src/repositories/WorkRecordRepository';
import { startTestApp, type TestApp } from '../helpers/testApp';

/** Page text as a reader gets it: tags dropped, entities decoded, spaces collapsed. */
function visibleText(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&#34;/g, '"')
    .replace(/\s+/g, ' ');
}

/** Seeds the timeline and applies the content packs, as `npm run seed` does. */
function seedContent(t: TestApp): void {
  const conn = t.app.database.connection;
  const profiles = new ProfileRepository(conn);
  const experiences = new ExperienceRepository(conn);
  profiles.upsert(RESUME_PROFILE);
  for (const entry of RESUME_TIMELINE) experiences.create(entry);
  applyContentPacks(conn, {
    packs: new ContentPackRepository(conn),
    profiles,
    experiences,
    projects: new ProjectRepository(conn),
    skills: new SkillRepository(conn),
    workRecords: new WorkRecordRepository(conn),
  });
}

describe('work record: before any content exists', () => {
  let t: TestApp;
  before(async () => {
    t = await startTestApp();
  });
  after(() => t.close());

  it('has no /work page, no home section and no sitemap entry', async () => {
    assert.equal((await t.browser().get('/work')).status, 404);
    assert.ok(!(await t.browser().get('/')).body.includes('id="record"'));
    assert.ok(!(await t.browser().get('/sitemap.xml')).body.includes('/work<'));
  });
});

describe('work record: seeded', () => {
  let t: TestApp;
  before(async () => {
    t = await startTestApp();
    seedContent(t);
  });
  after(() => t.close());

  it('renders the whole record at /work, with every item as text', async () => {
    const page = await t.browser().get('/work');
    assert.equal(page.status, 200);
    const text = visibleText(page.body);

    const record = ICT_WORK_RECORD;
    for (const expected of [record.title, record.meta, record.lede, record.chartTitle]) {
      assert.ok(text.includes(expected), expected);
    }
    for (const figure of record.figures) {
      assert.ok(text.includes(figure.value) && text.includes(figure.label), figure.label);
    }
    for (const month of record.months) assert.ok(text.includes(month.caption), month.caption);
    assert.ok(text.includes(record.chartNote));
    for (const project of ICT_PROJECTS) {
      assert.ok(text.includes(project.title) && text.includes(project.summary), project.title);
      for (const line of project.description.split('\n')) {
        assert.ok(text.includes(line.slice(2)), line);
      }
    }
    for (const item of record.beyondItems) {
      assert.ok(text.includes(item.title) && text.includes(item.body), item.title);
    }
    assert.ok(text.includes(record.sourceNote));
  });

  it('draws the chart accessibly and without inline styles', async () => {
    const { body } = await t.browser().get('/work');
    assert.equal(body.match(/<li class="pace__month/g)?.length, 10);
    assert.equal(body.match(/pace__month is-peak/g)?.length, 1);
    assert.equal(body.match(/is-partial/g)?.length, 1);
    // The peak and the part month are labelled in words, not by colour alone.
    assert.match(body, /<span class="pace__tag">Peak<\/span> MyICT switched off/);
    assert.match(body, /Part month<\/span> 12-service release \(month to 4 Dec\)/);
    // Bars are decoration; their sizes are attributes, which the CSP allows.
    assert.equal(body.match(/<svg class="pace__bar"[^>]*aria-hidden="true"/g)?.length, 10);
    assert.match(body, /<rect class="pace__bar-col" x="0" y="0.0" width="100" height="100.0"/);
    assert.ok(!/\sstyle=/.test(body));
  });

  it('opens the home page with the current headline, lead and focus', async () => {
    const text = visibleText((await t.browser().get('/')).body);
    assert.ok(text.includes('AI Software Engineer'));
    assert.ok(text.includes('I build LLM agents and the platforms around them'));
    assert.ok(text.includes('Agents · Platforms · Rust'));
  });

  it('leads the home page with the figures, the chart and links to all six areas', async () => {
    const { body } = await t.browser().get('/');
    const text = visibleText(body);
    assert.ok(body.includes('id="record"'));
    for (const figure of ICT_WORK_RECORD.figures) assert.ok(text.includes(figure.label));
    assert.equal(body.match(/<li class="pace__month/g)?.length, 10);
    for (const project of ICT_PROJECTS) {
      assert.ok(body.includes(`href="/projects/${project.slug}"`), project.slug);
    }
    assert.ok(body.includes('href="/work"'));
  });

  it('puts the role, its six bullets and the merged skills on the CV', async () => {
    const text = visibleText((await t.browser().get('/cv')).body);
    assert.ok(text.includes('Aug 2025 — Present'));
    assert.ok(text.includes('AI Implementation Specialist, Innovation team'));
    assert.ok(text.includes('promoted within 8 months'));
    assert.ok(text.includes(ICT_WORK_RECORD.lede));
    assert.ok(!text.includes('Aug 2025 — Apr 2026'), 'no second, overlapping ICT entry');
    for (const bullet of ICT_EXPERIENCE.highlights) assert.ok(text.includes(bullet), bullet);
    for (const skill of ICT_SKILLS) assert.ok(text.includes(skill.name), skill.name);
  });

  it('gives each area its own project page and lists /work in the sitemap', async () => {
    const project = ICT_PROJECTS[3];
    const page = await t.browser().get(`/projects/${project.slug}`);
    assert.equal(page.status, 200);
    assert.equal(page.body.match(/<li>/g)?.length, project.description.split('\n').length);
    assert.ok(page.body.includes('href="/work"'));
    assert.ok(!page.body.includes('Tech stack'), 'no empty tech-stack panel');
    assert.ok((await t.browser().get('/sitemap.xml')).body.includes('http://site.test/work<'));
  });

  it('lets the admin edit the record, and rejects a malformed chart line', async () => {
    const admin = await t.adminBrowser();
    const form = await admin.get('/admin/work-record');
    assert.equal(form.status, 200);
    assert.ok(form.body.includes('Oct | 229 | MyICT switched off'));

    const fields = {
      title: 'Edited title',
      meta: ICT_WORK_RECORD.meta,
      lede: 'A new introduction <script>alert(1)</script>',
      figures: '5 | things counted',
      chartTitle: 'Chart',
      chartSubtitle: '',
      months: 'Jan | 2 | first\nFeb | 4 | second | partial',
      chartNote: '',
      builtIntro: '',
      projectCategory: 'ICT',
      beyondIntro: '',
      beyondItems: 'One | thing',
      sourceNote: '',
    };
    const bad = await admin.submit('/admin/work-record', '/admin/work-record', {
      ...fields,
      months: 'Jan | two | first',
    });
    assert.equal(bad.status, 422);
    assert.ok(bad.body.includes('Line 1: the count must be a whole number'));

    const saved = await admin.submit('/admin/work-record', '/admin/work-record', fields);
    assert.equal(saved.status, 302);
    const page = await t.browser().get('/work');
    assert.ok(page.body.includes('Edited title'));
    assert.ok(!page.body.includes('<script>alert(1)</script>'));
    assert.equal(page.body.match(/<li class="pace__month/g)?.length, 2);
    assert.equal(page.body.match(/pace__month is-peak/g)?.length, 1);
  });

  it('requires sign-in to edit, and removing the record hides the page', async () => {
    assert.equal((await t.browser().get('/admin/work-record')).status, 302);
    const admin = await t.adminBrowser();
    const removed = await admin.submit('/admin/work-record', '/admin/work-record/delete', {});
    assert.equal(removed.status, 302);
    assert.equal((await t.browser().get('/work')).status, 404);
    assert.equal((await t.browser().get('/')).status, 200);
  });
});
