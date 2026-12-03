import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  applyContentPacks,
  HIGHLIGHTS_V1,
  ICT_HIGHLIGHTS_PACK,
  LEGACY_SEED,
  type ContentRepositories,
} from '../../src/db/contentPacks';
import type { Database } from '../../src/db/Database';
import {
  ICT_EXPERIENCE,
  ICT_LEDE,
  ICT_PROGRESSION,
  ICT_PROJECTS,
  ICT_SKILLS,
  ICT_WORK_RECORD,
} from '../../src/db/ictContent';
import { RESUME_PROFILE, RESUME_TIMELINE } from '../../src/db/resumeData';
import {
  formatFigureLines,
  formatMonthLines,
  formatNoteLines,
  parseFigureLines,
  parseMonthLines,
  parseNoteLines,
} from '../../src/models/WorkRecord';
import { ContentPackRepository } from '../../src/repositories/ContentPackRepository';
import { ExperienceRepository } from '../../src/repositories/ExperienceRepository';
import { ProfileRepository } from '../../src/repositories/ProfileRepository';
import { ProjectRepository } from '../../src/repositories/ProjectRepository';
import { SkillRepository } from '../../src/repositories/SkillRepository';
import { WorkRecordRepository } from '../../src/repositories/WorkRecordRepository';
import { ContentService } from '../../src/services/ContentService';
import { PersonaService } from '../../src/services/PersonaService';
import { ProfileService } from '../../src/services/ProfileService';
import { ProjectService } from '../../src/services/ProjectService';
import { buildChart, WorkRecordService } from '../../src/services/WorkRecordService';
import { workRecordSchema } from '../../src/utils/validation';
import { paragraphsHtml } from '../../src/utils/viewHelpers';
import { memoryDatabase } from '../helpers/fakes';

describe('work record line formats', () => {
  it('round-trips every list through its text form', () => {
    const { figures, months, beyondItems } = ICT_WORK_RECORD;
    assert.deepEqual(parseFigureLines(formatFigureLines(figures)), { ok: true, items: figures });
    assert.deepEqual(parseMonthLines(formatMonthLines(months)), { ok: true, items: months });
    assert.deepEqual(parseNoteLines(formatNoteLines(beyondItems)), {
      ok: true,
      items: beyondItems,
    });
  });

  it('skips blank lines and reports the line a mistake is on', () => {
    assert.deepEqual(parseMonthLines('Mar | 7 | a\n\nApr | lots | b'), {
      ok: false,
      error: 'Line 3: the count must be a whole number',
    });
    assert.equal(parseMonthLines('Dec | 27 | c | maybe').ok, false);
    assert.equal(parseFigureLines('just a number').ok, false);
    assert.equal(parseNoteLines('Title only |').ok, false);
  });

  it('the form schema rejects a bad list and accepts the real record', () => {
    const form = {
      ...ICT_WORK_RECORD,
      figures: formatFigureLines(ICT_WORK_RECORD.figures),
      months: formatMonthLines(ICT_WORK_RECORD.months),
      beyondItems: formatNoteLines(ICT_WORK_RECORD.beyondItems),
    };
    assert.deepEqual(workRecordSchema.parse(form), ICT_WORK_RECORD);
    assert.equal(workRecordSchema.safeParse({ ...form, months: 'Mar | x' }).success, false);
    assert.equal(workRecordSchema.safeParse({ ...form, title: ' ' }).success, false);
  });
});

describe('buildChart', () => {
  it('scales bars against the busiest month and marks it as the peak', () => {
    const chart = buildChart(ICT_WORK_RECORD.months);
    const october = chart.find((month) => month.label === 'Oct');
    assert.deepEqual(
      chart.filter((month) => month.peak).map((month) => month.label),
      ['Oct'],
    );
    assert.equal(october?.percent, 100);
    assert.equal(chart[0].percent, 3.1); // 7 of 229
    assert.equal(chart.at(-1)?.partial, true);
  });

  it('copes with no months and with all-zero months', () => {
    assert.deepEqual(buildChart([]), []);
    const flat = buildChart([{ label: 'Jan', count: 0, caption: '', partial: false }]);
    assert.equal(flat[0].percent, 0);
    assert.equal(flat[0].peak, false);
  });
});

describe('paragraphsHtml bullet lists', () => {
  it('turns a block of "- " lines into an escaped list', () => {
    assert.equal(
      paragraphsHtml('Intro\n\n- one\n- <b>two</b>'),
      '<p>Intro</p>\n<ul>\n<li>one</li>\n<li>&lt;b&gt;two&lt;/b&gt;</li>\n</ul>',
    );
    assert.equal(paragraphsHtml('- only some\nlines'), '<p>- only some<br>lines</p>');
  });
});

describe('the ICT content, as written by its owner', () => {
  it('keeps every item: 4 figures, 10 months, 6 areas, 10 notes, 6 CV bullets', () => {
    assert.equal(ICT_WORK_RECORD.figures.length, 4);
    assert.equal(ICT_WORK_RECORD.months.length, 10);
    assert.equal(ICT_PROJECTS.length, 6);
    assert.equal(ICT_WORK_RECORD.beyondItems.length, 10);
    assert.equal(ICT_EXPERIENCE.highlights.length, 6);
    assert.equal(
      ICT_PROJECTS.reduce((sum, project) => sum + project.description.split('\n').length, 0),
      29,
    );
  });

  it('has monthly counts that add up to the headline figure', () => {
    const total = ICT_WORK_RECORD.months.reduce((sum, month) => sum + month.count, 0);
    assert.equal(total, 1083);
    assert.equal(ICT_WORK_RECORD.figures[0].value, '1,083');
  });
});

describe('content packs', () => {
  let db: Database;
  let repos: ContentRepositories;
  const apply = () => applyContentPacks(db.connection, repos);

  beforeEach(() => {
    db = memoryDatabase();
    const conn = db.connection;
    repos = {
      packs: new ContentPackRepository(conn),
      profiles: new ProfileRepository(conn),
      experiences: new ExperienceRepository(conn),
      projects: new ProjectRepository(conn),
      skills: new SkillRepository(conn),
      workRecords: new WorkRecordRepository(conn),
    };
  });
  afterEach(() => db.close());

  it('fills a freshly seeded database without duplicating the current role', () => {
    repos.profiles.upsert(RESUME_PROFILE);
    for (const entry of RESUME_TIMELINE) repos.experiences.create(entry);
    repos.skills.create({ name: 'rust', category: 'Languages', sortOrder: 0 });

    apply();

    assert.deepEqual(repos.workRecords.get()?.months, ICT_WORK_RECORD.months);
    const current = repos.experiences.findByKind('work').filter((e) => e.endDate === null);
    assert.equal(current.length, 1);
    assert.deepEqual(current[0].highlights, ICT_EXPERIENCE.highlights);
    assert.deepEqual(
      repos.projects.findVisible().map((project) => project.title),
      ICT_PROJECTS.map((project) => project.title),
    );
    const skills = repos.skills.findAll().map((skill) => skill.name.toLowerCase());
    assert.equal(new Set(skills).size, skills.length, 'no skill is listed twice');
    for (const skill of ICT_SKILLS) assert.ok(skills.includes(skill.name.toLowerCase()));
  });

  /** The Associate entry exactly as the first seed wrote it. */
  const seededEarlierRole = {
    ...ICT_EXPERIENCE,
    role: LEGACY_SEED.earlierRole,
    summary: LEGACY_SEED.earlierSummary,
    highlights: [],
    startDate: 'Aug 2025',
    endDate: 'Apr 2026',
    sortOrder: 5,
  };

  it('merges the two roles an older seed wrote into one entry showing the progression', () => {
    repos.profiles.upsert({
      ...RESUME_PROFILE,
      headline: LEGACY_SEED.headline,
      bio: LEGACY_SEED.bio,
    });
    const legacy = repos.experiences.create({
      ...ICT_EXPERIENCE,
      role: LEGACY_SEED.currentRole,
      summary: LEGACY_SEED.currentSummary,
      highlights: [],
      startDate: 'Apr 2026',
      sortOrder: 4,
    });
    repos.experiences.create(seededEarlierRole);

    apply();

    const entries = repos.experiences.findAll();
    assert.equal(entries.length, 1, 'no overlapping second ICT entry');
    assert.equal(entries[0].id, legacy.id);
    assert.equal(entries[0].role, 'AI Implementation Specialist, Innovation team');
    assert.equal(entries[0].startDate, 'Aug 2025');
    assert.equal(entries[0].endDate, null);
    assert.equal(entries[0].sortOrder, 4, 'keeps its place in the timeline');
    assert.ok(entries[0].summary?.startsWith(ICT_PROGRESSION));
    assert.ok(entries[0].summary?.endsWith(ICT_LEDE));
    assert.match(ICT_PROGRESSION, /Associate AI Software Engineer.*promoted within 8 months/);
    assert.equal(repos.profiles.get()?.headline, RESUME_PROFILE.headline);
    assert.equal(repos.profiles.get()?.bio, RESUME_PROFILE.bio);
  });

  it('upgrades a database that already had the first highlights pack', () => {
    repos.packs.markApplied(ICT_HIGHLIGHTS_PACK);
    repos.profiles.upsert({
      ...RESUME_PROFILE,
      headline: LEGACY_SEED.headline,
      bio: HIGHLIGHTS_V1.bio,
    });
    repos.workRecords.upsert({ ...ICT_WORK_RECORD, meta: HIGHLIGHTS_V1.meta });
    repos.experiences.create({
      ...ICT_EXPERIENCE,
      role: HIGHLIGHTS_V1.role,
      startDate: HIGHLIGHTS_V1.startDate,
      summary: ICT_LEDE,
    });
    repos.experiences.create(seededEarlierRole);

    assert.equal(apply().length, 3);

    const work = repos.experiences.findByKind('work');
    assert.equal(work.length, 1);
    assert.equal(work[0].role, ICT_EXPERIENCE.role);
    assert.equal(work[0].startDate, 'Aug 2025');
    assert.deepEqual(work[0].highlights, ICT_EXPERIENCE.highlights);
    assert.equal(repos.workRecords.get()?.meta, ICT_WORK_RECORD.meta);
    assert.equal(repos.profiles.get()?.headline, 'AI Software Engineer');
    assert.equal(repos.profiles.get()?.bio, RESUME_PROFILE.bio);
  });

  it('keeps an earlier-role entry or a headline that was edited by hand', () => {
    repos.profiles.upsert({ ...RESUME_PROFILE, headline: 'My own headline' });
    repos.experiences.create({ ...seededEarlierRole, summary: 'Reworded by hand.' });

    apply();

    assert.equal(repos.experiences.findByKind('work').length, 2);
    assert.equal(repos.profiles.get()?.headline, 'My own headline');
  });

  it('never overwrites content edited in the admin panel', () => {
    repos.profiles.upsert({ ...RESUME_PROFILE, bio: 'My own words.' });
    const edited = repos.experiences.create({
      ...ICT_EXPERIENCE,
      role: LEGACY_SEED.currentRole,
      summary: 'Reworded by hand.',
      highlights: [],
    });
    repos.workRecords.upsert({ ...ICT_WORK_RECORD, title: 'My title' });
    repos.projects.create({ ...ICT_PROJECTS[0], title: 'Renamed portal', sortOrder: 3 });

    apply();

    assert.equal(repos.profiles.get()?.bio, 'My own words.');
    assert.equal(repos.experiences.findById(edited.id)?.summary, 'Reworded by hand.');
    assert.equal(repos.experiences.findByKind('work')[0].role, ICT_EXPERIENCE.role);
    assert.equal(repos.workRecords.get()?.title, 'My title');
    assert.equal(repos.projects.findBySlug(ICT_PROJECTS[0].slug)?.title, 'Renamed portal');
    assert.equal(repos.projects.findAll().length, ICT_PROJECTS.length);
  });

  it('applies once: content removed afterwards stays removed', () => {
    assert.equal(apply().length, 7);
    repos.workRecords.delete();
    for (const project of repos.projects.findAll()) repos.projects.delete(project.id);

    assert.deepEqual(apply(), []);
    assert.equal(repos.workRecords.get(), null);
    assert.equal(repos.projects.findAll().length, 0);
  });

  it('gives the interview persona the whole record, with each area once', () => {
    apply();
    const prompt = new PersonaService(
      new ProfileService(repos.profiles),
      new ContentService(repos.experiences, repos.skills),
      new ProjectService(repos.projects),
      new WorkRecordService(repos.workRecords, repos.projects),
    ).buildSystemPrompt();

    assert.match(prompt, /1,083 pull requests merged since March 2026/);
    assert.match(prompt, /Oct: 229 \(peak\)/);
    assert.match(prompt, /Dec: 27 \(partial month\)/);
    assert.ok(prompt.includes(ICT_WORK_RECORD.chartNote));
    for (const item of ICT_WORK_RECORD.beyondItems) assert.ok(prompt.includes(item.body));
    for (const bullet of ICT_EXPERIENCE.highlights) assert.ok(prompt.includes(bullet));
    for (const project of ICT_PROJECTS) {
      assert.equal(prompt.split(`- ${project.title}`).length, 2, project.title);
    }
  });
});
