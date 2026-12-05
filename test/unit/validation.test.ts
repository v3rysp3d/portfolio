import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  accessRequestSchema,
  createInterviewMessageSchema,
  experienceSchema,
  fieldErrors,
  loginSchema,
  passwordChangeSchema,
  profileSchema,
  projectSchema,
  skillSchema,
} from '../../src/utils/validation';

const project = { title: 'Site', summary: 'A site.' };

describe('projectSchema', () => {
  it('coerces raw form strings into typed values', () => {
    const data = projectSchema.parse({
      ...project,
      slug: '',
      description: 'Body',
      techStack: 'Rust, TypeScript\nRust,  ,SQLite',
      featured: 'on',
      sortOrder: '7',
      repoUrl: ' https://github.com/x/y ',
    });
    assert.equal(data.slug, null);
    assert.deepEqual(data.techStack, ['Rust', 'TypeScript', 'SQLite']);
    assert.equal(data.featured, true);
    assert.equal(data.visible, false, 'an unchecked checkbox is absent from the form');
    assert.equal(data.sortOrder, 7);
    assert.equal(data.repoUrl, 'https://github.com/x/y');
    assert.equal(data.demoUrl, null);
  });

  it('requires a title and summary', () => {
    const result = projectSchema.safeParse({ title: '  ', summary: '' });
    assert.equal(result.success, false);
    const errors = fieldErrors(result.error!);
    assert.equal(errors.title, 'Title is required');
    assert.equal(errors.summary, 'Summary is required');
  });

  it('only accepts http(s) URLs, so a link can never be a script', () => {
    for (const url of ['javascript:alert(1)', 'data:text/html,<script>', 'vbscript:x', '//evil']) {
      const result = projectSchema.safeParse({ ...project, repoUrl: url });
      assert.equal(result.success, false, `${url} must be rejected`);
    }
    assert.equal(projectSchema.safeParse({ ...project, demoUrl: 'http://ok.test' }).success, true);
  });

  it('restricts slugs to URL-safe characters', () => {
    assert.equal(projectSchema.safeParse({ ...project, slug: 'my-project-2' }).success, true);
    for (const slug of ['My Project', '../admin', 'a/b', 'a"b']) {
      assert.equal(projectSchema.safeParse({ ...project, slug }).success, false);
    }
  });

  it('enforces length limits', () => {
    assert.equal(projectSchema.safeParse({ ...project, title: 'x'.repeat(201) }).success, false);
    assert.equal(
      projectSchema.safeParse({ ...project, description: 'x'.repeat(20_001) }).success,
      false,
    );
  });
});

describe('profileSchema', () => {
  it('treats blank optional fields as null and validates the email', () => {
    const data = profileSchema.parse({ name: 'A', headline: 'B', email: '', bio: '  ' });
    assert.equal(data.email, null);
    assert.equal(data.bio, null);
    assert.equal(
      profileSchema.safeParse({ name: 'A', headline: 'B', email: 'nope' }).success,
      false,
    );
  });
});

describe('experienceSchema', () => {
  it('falls back to "work" for an unknown kind', () => {
    const data = experienceSchema.parse({ company: 'Acme', role: 'Dev', kind: 'hacker' });
    assert.equal(data.kind, 'work');
    assert.equal(
      experienceSchema.parse({ company: 'U', role: 'BSc', kind: 'education' }).kind,
      'education',
    );
  });
});

describe('skillSchema', () => {
  it('defaults the category', () => {
    assert.equal(skillSchema.parse({ name: 'Rust', category: ' ' }).category, 'General');
  });
});

describe('loginSchema', () => {
  it('rejects empty or oversized credentials', () => {
    assert.equal(loginSchema.safeParse({ username: '', password: 'x' }).success, false);
    assert.equal(loginSchema.safeParse({ username: 'a', password: '' }).success, false);
    assert.equal(
      loginSchema.safeParse({ username: 'a', password: 'x'.repeat(1025) }).success,
      false,
      'bounds the work an attacker can make Argon2 do',
    );
  });

  it('rejects non-string values (repeated form keys arrive as arrays)', () => {
    assert.equal(loginSchema.safeParse({ username: ['a', 'b'], password: 'x' }).success, false);
  });
});

describe('passwordChangeSchema', () => {
  const base = { currentPassword: 'old', newPassword: 'a-long-new-password', confirmPassword: '' };

  it('requires 12+ characters and a matching confirmation', () => {
    assert.equal(
      passwordChangeSchema.safeParse({ ...base, confirmPassword: base.newPassword }).success,
      true,
    );
    const short = passwordChangeSchema.safeParse({
      ...base,
      newPassword: 'short',
      confirmPassword: 'short',
    });
    assert.match(fieldErrors(short.error!).newPassword, /12 characters/);
    const mismatch = passwordChangeSchema.safeParse({ ...base, confirmPassword: 'different-one' });
    assert.match(fieldErrors(mismatch.error!).confirmPassword, /do not match/);
  });
});

describe('accessRequestSchema', () => {
  it('requires a valid email and keeps the honeypot value for the controller', () => {
    assert.equal(accessRequestSchema.safeParse({ email: 'nope' }).success, false);
    assert.equal(accessRequestSchema.safeParse({}).success, false);
    const data = accessRequestSchema.parse({ email: ' a@b.co ', website: 'http://spam' });
    assert.equal(data.email, 'a@b.co');
    assert.equal(data.website, 'http://spam');
    assert.equal(data.name, null);
  });

  it('rejects an email carrying header-injection characters', () => {
    assert.equal(accessRequestSchema.safeParse({ email: 'a@b.co\r\nBcc: x@y.z' }).success, false);
  });
});

describe('createInterviewMessageSchema', () => {
  const schema = createInterviewMessageSchema(10);

  it('trims, and enforces the configured maximum length', () => {
    assert.equal(schema.parse({ message: '  hi  ' }).message, 'hi');
    assert.equal(schema.safeParse({ message: '   ' }).success, false);
    assert.equal(schema.safeParse({ message: 'x'.repeat(10) }).success, true);
    const tooLong = schema.safeParse({ message: 'x'.repeat(11) });
    assert.match(fieldErrors(tooLong.error!).message, /under 10 characters/);
  });
});
