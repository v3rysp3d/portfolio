import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseId } from '../../src/controllers/support';
import type { Profile } from '../../src/models/Profile';
import { hoursFrom, isPast } from '../../src/utils/clock';
import { NotFoundError } from '../../src/utils/errors';
import { hashPrompt } from '../../src/utils/promptHash';
import { buildPersonJsonLd, buildWebSiteJsonLd } from '../../src/utils/seo';
import { slugify } from '../../src/utils/slug';
import {
  displayHost,
  displayUrl,
  escapeHtml,
  formatDateRange,
  indexLabel,
  initials,
  paragraphsHtml,
} from '../../src/utils/viewHelpers';

const profile: Profile = {
  name: 'Ada Example',
  headline: 'Engineer',
  location: 'Auckland',
  email: 'ada@example.com',
  bio: null,
  githubUrl: 'https://github.com/ada',
  linkedinUrl: null,
  websiteUrl: null,
  resumeUrl: null,
  updatedAt: '',
};

describe('view helpers', () => {
  it('escapeHtml neutralises every HTML metacharacter', () => {
    assert.equal(
      escapeHtml(`<a href="x" onclick='y'>&</a>`),
      '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
  });

  it('paragraphsHtml escapes first, then adds only its own markup', () => {
    assert.equal(
      paragraphsHtml('One\nline two\r\n\r\n<script>alert(1)</script>'),
      '<p>One<br>line two</p>\n<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>',
    );
    assert.equal(paragraphsHtml(null), '');
    assert.equal(paragraphsHtml('  \n\n  '), '');
  });

  it('formats date ranges, initials, hosts and index labels', () => {
    assert.equal(formatDateRange('Jan 2024', null), 'Jan 2024 — Present');
    assert.equal(formatDateRange('2022', '2023'), '2022 — 2023');
    assert.equal(formatDateRange(null, null), '');
    assert.equal(initials('Ada Mary Example'), 'AE');
    assert.equal(initials('ada'), 'AD');
    assert.equal(initials('  '), '?');
    assert.equal(displayHost('https://www.github.com/ada'), 'github.com');
    assert.equal(displayHost('not a url'), '');
    assert.equal(displayUrl('https://www.linkedin.com/in/ada/'), 'linkedin.com/in/ada');
    assert.equal(indexLabel(0), '01');
  });
});

describe('slugify', () => {
  it('produces lowercase, hyphenated ASCII', () => {
    assert.equal(slugify('  Hello, Wörld!  '), 'hello-world');
    assert.equal(slugify('---'), '');
    assert.equal(slugify('x'.repeat(200)).length, 120);
  });
});

describe('JSON-LD', () => {
  it('cannot break out of its <script> block', () => {
    const hostile = { ...profile, name: '</script><script>alert(1)</script>' };
    const json = buildWebSiteJsonLd(hostile, 'https://example.com/');
    assert.ok(!json.includes('</script>'));
    assert.equal(JSON.parse(json).name, `${hostile.name} — Engineer`);
  });

  it('describes the person from profile and timeline', () => {
    const data = JSON.parse(buildPersonJsonLd(profile, [], [], 'https://example.com/cv'));
    assert.equal(data['@type'], 'Person');
    assert.equal(data.email, 'mailto:ada@example.com');
    assert.deepEqual(data.sameAs, ['https://github.com/ada']);
    assert.equal(data.worksFor, undefined);
  });
});

describe('small utilities', () => {
  it('hashPrompt is stable and short', () => {
    assert.equal(hashPrompt('a'), hashPrompt('a'));
    assert.notEqual(hashPrompt('a'), hashPrompt('b'));
    assert.match(hashPrompt('a'), /^[0-9a-f]{12}$/);
  });

  it('clock helpers compare ISO timestamps', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    assert.equal(hoursFrom(now, 2), '2026-01-01T02:00:00.000Z');
    assert.equal(isPast('2025-12-31T23:59:59Z', now), true);
    assert.equal(isPast('2026-01-01T00:00:01Z', now), false);
    assert.equal(isPast('garbage', now), false);
  });

  it('parseId accepts only positive integers', () => {
    assert.equal(parseId('42'), 42);
    for (const raw of ['0', '-1', '1.5', '1e3', 'abc', '', '12abc', undefined]) {
      assert.throws(() => parseId(raw), NotFoundError, String(raw));
    }
  });
});
