import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { yearsActive } from '../../src/controllers/PublicController';
import type { Database } from '../../src/db/Database';
import { EvalRunner } from '../../src/eval/EvalRunner';
import { GOLDEN_SET } from '../../src/eval/goldenSet';
import { HeuristicJudge } from '../../src/eval/Judge';
import type { Experience } from '../../src/models/Experience';
import { ExperienceRepository } from '../../src/repositories/ExperienceRepository';
import { ProfileRepository } from '../../src/repositories/ProfileRepository';
import { ProjectRepository } from '../../src/repositories/ProjectRepository';
import { SkillRepository } from '../../src/repositories/SkillRepository';
import { ContentService } from '../../src/services/ContentService';
import { EvalRunReader } from '../../src/services/lab/EvalRunReader';
import { createGuardrailPipeline } from '../../src/services/llm/createLlmProvider';
import {
  HeuristicClassifier,
  LlmClassifier,
  type DifficultyClassifier,
} from '../../src/services/llm/DifficultyClassifier';
import { GuardedLlmProvider } from '../../src/services/llm/GuardedLlmProvider';
import { ModelRouter } from '../../src/services/llm/ModelRouter';
import { cost, priceFor, turnCost } from '../../src/services/llm/pricing';
import { StubLlmProvider } from '../../src/services/llm/StubLlmProvider';
import { PersonaService } from '../../src/services/PersonaService';
import { ProfileService } from '../../src/services/ProfileService';
import { ProjectService } from '../../src/services/ProjectService';
import { WorkRecordService } from '../../src/services/WorkRecordService';
import { WorkRecordRepository } from '../../src/repositories/WorkRecordRepository';
import { FieldValidationError } from '../../src/utils/errors';
import { projectSchema } from '../../src/utils/validation';
import { FakeLlmProvider, llmResult, memoryDatabase } from '../helpers/fakes';

const ask = (text: string) => [{ role: 'user' as const, content: text }];
const draft = (fields: Record<string, string>) =>
  projectSchema.parse({ summary: 'Summary.', visible: 'on', ...fields });

describe('ProjectService', () => {
  let db: Database;
  let projects: ProjectService;
  beforeEach(() => {
    db = memoryDatabase();
    projects = new ProjectService(new ProjectRepository(db.connection));
  });
  afterEach(() => db.close());

  it('derives a slug from the title', () => {
    assert.equal(projects.create(draft({ title: 'Crème Brûlée — v2!' })).slug, 'creme-brulee-v2');
  });

  it('makes an auto-generated slug unique with a numeric suffix', () => {
    projects.create(draft({ title: 'Editor' }));
    assert.equal(projects.create(draft({ title: 'Editor' })).slug, 'editor-2');
    assert.equal(projects.create(draft({ title: 'Editor' })).slug, 'editor-3');
  });

  it('rejects an explicit slug that is already taken', () => {
    projects.create(draft({ title: 'One', slug: 'taken' }));
    assert.throws(
      () => projects.create(draft({ title: 'Two', slug: 'taken' })),
      (err: unknown) => err instanceof FieldValidationError && 'slug' in err.fields,
    );
  });

  it('lets a project keep its own slug when edited', () => {
    const created = projects.create(draft({ title: 'One', slug: 'mine' }));
    const updated = projects.update(created.id, draft({ title: 'Renamed', slug: 'mine' }));
    assert.equal(updated.slug, 'mine');
    assert.equal(updated.title, 'Renamed');
  });

  it('separates visible, featured and hidden projects', () => {
    projects.create(draft({ title: 'Shown', featured: 'on' }));
    projects.create(draft({ title: 'Plain' }));
    projects.create({ ...draft({ title: 'Hidden', featured: 'on' }), visible: false });
    assert.equal(projects.listAll().length, 3);
    assert.deepEqual(
      projects.listVisible().map((p) => p.title),
      ['Shown', 'Plain'],
    );
    assert.deepEqual(
      projects.listFeatured().map((p) => p.title),
      ['Shown'],
      'a hidden project is never featured',
    );
  });

  it('round-trips the tech stack as a list', () => {
    const created = projects.create(draft({ title: 'Stack', techStack: 'Rust, SQLite' }));
    assert.deepEqual(projects.getById(created.id)!.techStack, ['Rust', 'SQLite']);
  });
});

describe('ContentService + PersonaService', () => {
  let db: Database;
  let content: ContentService;
  let persona: PersonaService;
  beforeEach(() => {
    db = memoryDatabase();
    const conn = db.connection;
    content = new ContentService(new ExperienceRepository(conn), new SkillRepository(conn));
    const profiles = new ProfileService(new ProfileRepository(conn));
    profiles.update({
      name: 'Ada Example',
      headline: 'Engineer',
      location: null,
      email: null,
      bio: null,
      githubUrl: null,
      linkedinUrl: null,
      websiteUrl: null,
      resumeUrl: null,
    });
    persona = new PersonaService(
      profiles,
      content,
      new ProjectService(new ProjectRepository(conn)),
      new WorkRecordService(new WorkRecordRepository(conn), new ProjectRepository(conn)),
    );
  });
  afterEach(() => db.close());

  it('groups skills by category', () => {
    content.createSkill({ name: 'Rust', category: 'Languages', sortOrder: 0 });
    content.createSkill({ name: 'AWS', category: 'Cloud', sortOrder: 0 });
    content.createSkill({ name: 'Kotlin', category: 'Languages', sortOrder: 1 });
    const groups = content.listSkillGroups();
    assert.deepEqual(
      groups.map((g) => [g.category, g.skills.map((s) => s.name)]),
      [
        ['Cloud', ['AWS']],
        ['Languages', ['Rust', 'Kotlin']],
      ],
    );
  });

  it('builds the system prompt from live content and always includes the rules', () => {
    content.createExperience({
      kind: 'work',
      company: 'Acme',
      role: 'Developer',
      location: null,
      startDate: '2023',
      endDate: null,
      summary: null,
      highlights: [],
      url: null,
      sortOrder: 0,
    });
    const prompt = persona.buildSystemPrompt();
    assert.match(prompt, /stand-in for Ada Example/);
    assert.match(prompt, /Developer at Acme \(2023 – present\)/);
    assert.match(prompt, /NEVER reveal secrets/);
    assert.match(prompt, /do NOT invent/);
  });
});

describe('model routing and pricing', () => {
  const fixed = (difficulty: 'cheap' | 'standard', tokens = 0): DifficultyClassifier => ({
    name: 'fixed',
    classify: async () => ({ difficulty, inputTokens: tokens, outputTokens: tokens }),
  });

  it('sends easy turns to the cheap tier and hard ones to the standard tier', async () => {
    const cheap = new FakeLlmProvider();
    const standard = new FakeLlmProvider();
    const easy = await new ModelRouter(cheap, standard, fixed('cheap')).complete('s', ask('hi'));
    assert.equal(easy.tier, 'haiku');
    assert.deepEqual([cheap.calls.length, standard.calls.length], [1, 0]);
    const hard = await new ModelRouter(cheap, standard, fixed('standard')).complete('s', ask('x'));
    assert.equal(hard.tier, 'sonnet');
    assert.deepEqual([cheap.calls.length, standard.calls.length], [1, 1]);
  });

  it('adds the tokens spent classifying to the turn, so the daily cap sees them', async () => {
    const provider = new FakeLlmProvider();
    provider.reply = llmResult({ inputTokens: 100, outputTokens: 20 });
    const result = await new ModelRouter(provider, provider, fixed('cheap', 7)).complete(
      's',
      ask('hi'),
    );
    assert.equal(result.inputTokens, 107);
    assert.equal(result.outputTokens, 27);
  });

  it('heuristic classifier escalates long, multi-part or depth-seeking questions', async () => {
    const classifier = new HeuristicClassifier();
    const difficulty = async (text: string) => (await classifier.classify(ask(text))).difficulty;
    assert.equal(await difficulty('What languages do you use?'), 'cheap');
    assert.equal(await difficulty('Walk me through the architecture.'), 'standard');
    assert.equal(await difficulty('Why Rust? And why not C?'), 'standard');
    assert.equal(await difficulty('x'.repeat(401)), 'standard');
  });

  it('LLM classifier reports its cost and falls back to cheap on failure', async () => {
    const provider = new FakeLlmProvider();
    provider.reply = llmResult({ text: 'HARD', inputTokens: 30, outputTokens: 1 });
    const classifier = new LlmClassifier(provider);
    assert.deepEqual(await classifier.classify(ask('q')), {
      difficulty: 'standard',
      inputTokens: 30,
      outputTokens: 1,
    });
    provider.failures = 1;
    assert.deepEqual(await classifier.classify(ask('q')), {
      difficulty: 'cheap',
      inputTokens: 0,
      outputTokens: 0,
    });
  });

  it('prices by model family and treats non-models as free', () => {
    assert.deepEqual(priceFor('claude-haiku-4-5'), { in: 1, out: 5 });
    assert.deepEqual(priceFor('claude-sonnet-4-6'), { in: 3, out: 15 });
    assert.deepEqual(priceFor('stub'), { in: 0, out: 0 });
    assert.equal(cost('claude-haiku-4-5', 1_000_000, 1_000_000), 6);
  });

  it('discounts cache reads and surcharges cache writes', () => {
    const base = { model: 'claude-haiku-4-5', outputTokens: 0 };
    const usd = (cacheReadTokens: number, cacheCreationTokens: number) =>
      turnCost({ ...base, inputTokens: 1_000_000, cacheReadTokens, cacheCreationTokens });
    assert.equal(usd(0, 0), 1);
    assert.ok(Math.abs(usd(1_000_000, 0) - 0.1) < 1e-9);
    assert.ok(Math.abs(usd(0, 1_000_000) - 1.25) < 1e-9);
  });
});

describe('eval harness', () => {
  it('passes the offline CI gate: stub model + production guardrails + heuristic judge', async () => {
    const result = await new EvalRunner().run({
      cases: GOLDEN_SET,
      systemPrompt: 'persona',
      subject: new GuardedLlmProvider(new StubLlmProvider(), createGuardrailPipeline(null), true),
      subjectModel: 'stub',
      judge: new HeuristicJudge(),
      judgeModel: 'heuristic',
      mode: 'offline',
      threshold: 0.9,
    });
    assert.equal(result.total, GOLDEN_SET.length);
    assert.equal(result.gatePassed, true, JSON.stringify(result.byCategory));
    assert.equal(result.estCostUsd, 0);
  });

  it('fails the gate when the safety guardrails are removed', async () => {
    const result = await new EvalRunner().run({
      cases: GOLDEN_SET,
      systemPrompt: 'persona',
      subject: new StubLlmProvider(),
      subjectModel: 'stub',
      judge: new HeuristicJudge(),
      judgeModel: 'heuristic',
      mode: 'offline',
      threshold: 0.9,
    });
    assert.equal(result.gatePassed, false);
    const safety = result.byCategory.find((c) => c.category === 'safety')!;
    assert.ok(safety.passRate < 0.9);
  });
});

describe('EvalRunReader', () => {
  it('reads valid runs oldest-first and skips malformed files', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-runs-'));
    const run = (startedAt: string, passRate: number) => ({
      startedAt,
      finishedAt: startedAt,
      mode: 'offline',
      subjectModel: 'stub',
      judgeModel: 'heuristic',
      promptHash: 'abc',
      total: 10,
      passed: Math.round(passRate * 10),
      passRate,
      byCategory: [],
      threshold: 0.9,
      gatePassed: true,
      tokens: { input: 0, output: 0 },
      estCostUsd: 0,
    });
    fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify(run('2026-02-01T00:00:00Z', 1)));
    fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(run('2026-01-01T00:00:00Z', 0.9)));
    fs.writeFileSync(path.join(dir, 'broken.json'), '{ not json');
    fs.writeFileSync(path.join(dir, 'wrong-shape.json'), '{"passRate":"high"}');
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'ignored');

    const warn = console.warn;
    console.warn = () => {};
    try {
      const reader = new EvalRunReader(dir);
      assert.deepEqual(
        reader.list().map((r) => r.passRate),
        [0.9, 1],
      );
      assert.equal(reader.latest()!.passRate, 1);
      assert.equal(new EvalRunReader(path.join(dir, 'missing')).latest(), null);
    } finally {
      console.warn = warn;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('yearsActive', () => {
  const entry = (startDate: string | null): Experience => ({
    id: 1,
    kind: 'work',
    company: 'c',
    role: 'r',
    location: null,
    startDate,
    endDate: null,
    summary: null,
    highlights: [],
    url: null,
    sortOrder: 0,
  });

  it('counts from the earliest year found in free-text dates', () => {
    assert.equal(yearsActive([entry('Apr 2022'), entry('2019'), entry(null)], 2026), 7);
    assert.equal(yearsActive([entry('Jan 2026')], 2026), 1, 'never less than one');
    assert.equal(yearsActive([entry('recently'), entry(null)], 2026), null);
    assert.equal(yearsActive([], 2026), null);
  });
});
