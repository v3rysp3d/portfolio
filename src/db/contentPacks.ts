import type { ContentPackRepository } from '../repositories/ContentPackRepository';
import type { ExperienceRepository } from '../repositories/ExperienceRepository';
import type { ProfileRepository } from '../repositories/ProfileRepository';
import type { ProjectRepository } from '../repositories/ProjectRepository';
import type { SkillRepository } from '../repositories/SkillRepository';
import type { WorkRecordRepository } from '../repositories/WorkRecordRepository';
import type { SqliteConnection } from './Database';
import { ICT_EXPERIENCE, ICT_LEDE, ICT_PROJECTS, ICT_SKILLS, ICT_WORK_RECORD } from './ictContent';
import { RESUME_PROFILE } from './resumeData';

/**
 * Content packs: named, one-off additions of real content, applied by the
 * seeder on both fresh and existing databases.
 *
 * A pack only ever adds what is missing, or replaces text that is still
 * exactly what an earlier seed wrote. Anything edited in the admin panel is
 * left alone, and once a pack is recorded as applied it never runs again — so
 * deleting or rewording its content afterwards sticks.
 */

export interface ContentRepositories {
  packs: ContentPackRepository;
  profiles: ProfileRepository;
  experiences: ExperienceRepository;
  projects: ProjectRepository;
  skills: SkillRepository;
  workRecords: WorkRecordRepository;
}

export const ICT_HIGHLIGHTS_PACK = 'ict-highlights-2026-12';
export const ICT_PROGRESSION_PACK = 'ict-progression-2026-12';

/** What the first version of the seed wrote, used to recognise unedited rows. */
export const LEGACY_SEED = {
  headline: 'Software Engineer & AI Implementation Specialist',
  currentRole: 'AI Implementation Specialist',
  currentSummary:
    'Promoted to an intermediate-level role delivering AI-driven software-development solutions. ' +
    'Work includes autonomous AI agents built from the ground up, SAP integration, a ' +
    'Stripe-based e-commerce system that replaced Shopify, and custom-built replacements for ' +
    'Zendesk and Salesforce tooling.',
  earlierRole: 'Associate AI Software Engineer',
  earlierSummary:
    'Software engineering with Rust and AI-assisted development, including rewriting existing ' +
    'systems in Rust. Progressed from part-time to full-time.',
  bio:
    'I’m a software engineer based in Auckland, New Zealand. I graduated from Massey University in ' +
    '2025 with a Bachelor of Science in Computer Science, finishing my final year with an A− average.\n\n' +
    'Professionally I work on AI implementation for software-development solutions. In my own time I ' +
    'build across the stack — desktop and mobile apps, game mods, and systems software — in everything ' +
    'from TypeScript and Kotlin to Rust and C++. The projects below are all personal builds.',
} as const;

/** What the highlights pack wrote before the role was merged into one entry. */
export const HIGHLIGHTS_V1 = {
  role: 'Developer, Innovation team',
  startDate: 'Nov 2025',
  meta: 'Developer, Innovation team · November 2025 to now',
  bio:
    'I’m a software engineer based in Auckland, New Zealand. I graduated from Massey University in ' +
    '2025 with a Bachelor of Science in Computer Science, finishing my final year with an A− average.\n\n' +
    'Professionally I’m a developer in the AI-first Innovation team at Integrated Control Technology ' +
    '(ICT), where I’m the main developer of the Customer Portal and the creator of the Support Portal. ' +
    'In my own time I build across the stack — desktop and mobile apps, game mods, and systems ' +
    'software — in everything from TypeScript and Kotlin to Rust and C++.',
} as const;

type Pack = [name: string, apply: (repos: ContentRepositories) => string[]];

/** In the order they were written; each builds on the ones before it. */
const PACKS: Pack[] = [
  [ICT_HIGHLIGHTS_PACK, applyIctHighlights],
  [ICT_PROGRESSION_PACK, applyIctProgression],
];

/** Applies every pack that has not been applied yet; returns a log of what changed. */
export function applyContentPacks(conn: SqliteConnection, repos: ContentRepositories): string[] {
  const log: string[] = [];
  for (const [name, apply] of PACKS) {
    if (repos.packs.isApplied(name)) continue;
    conn.transaction(() => {
      log.push(...apply(repos));
      repos.packs.markApplied(name);
    })();
  }
  return log;
}

function applyIctHighlights(repos: ContentRepositories): string[] {
  return [
    addWorkRecord(repos.workRecords),
    setCurrentRole(repos.experiences),
    addCaseStudies(repos.projects),
    mergeSkills(repos.skills),
  ];
}

/**
 * One ICT entry that shows the progression, instead of one entry per title;
 * and a headline and bio that lead with the current work.
 */
function applyIctProgression(repos: ContentRepositories): string[] {
  return [
    mergeIctEntries(repos.experiences),
    refreshWorkRecordMeta(repos.workRecords),
    refreshProfile(repos.profiles),
  ];
}

function mergeIctEntries(experiences: ExperienceRepository): string {
  const work = experiences.findByKind('work');
  const notes: string[] = [];

  // The entry the highlights pack first wrote, if nobody has edited it since.
  const v1 = work.find(
    (entry) =>
      entry.role === HIGHLIGHTS_V1.role &&
      entry.startDate === HIGHLIGHTS_V1.startDate &&
      entry.summary === ICT_LEDE &&
      entry.endDate === null,
  );
  if (v1) {
    experiences.update(v1.id, { ...ICT_EXPERIENCE, sortOrder: v1.sortOrder });
    notes.push('ICT entry updated to the current title with its progression.');
  }

  // The earlier title is now part of that entry's progression line. Only an
  // untouched seeded row is removed, and only if the merged entry exists.
  const merged = experiences
    .findByKind('work')
    .some((entry) => entry.role === ICT_EXPERIENCE.role && entry.endDate === null);
  const earlier = work.find(
    (entry) =>
      entry.role === LEGACY_SEED.earlierRole && entry.summary === LEGACY_SEED.earlierSummary,
  );
  if (merged && earlier) {
    experiences.delete(earlier.id);
    notes.push(`Separate “${LEGACY_SEED.earlierRole}” entry folded into it.`);
  }
  return notes.length > 0 ? notes.join(' ') : 'Timeline left as it is.';
}

function refreshWorkRecordMeta(workRecords: WorkRecordRepository): string {
  const record = workRecords.get();
  if (!record || record.meta !== HIGHLIGHTS_V1.meta) return 'Work record role line left as it is.';
  workRecords.upsert({ ...record, meta: ICT_WORK_RECORD.meta });
  return 'Work record role line updated to the current title.';
}

function addWorkRecord(workRecords: WorkRecordRepository): string {
  if (workRecords.get()) return 'Work record already present — left as it is.';
  workRecords.upsert(ICT_WORK_RECORD);
  return 'Work record added.';
}

/**
 * Makes the ICT role the current timeline entry. An untouched entry from the
 * first seed is replaced in place; an edited one is kept and the new entry is
 * added above it.
 */
function setCurrentRole(experiences: ExperienceRepository): string {
  const work = experiences.findByKind('work');
  if (work.some((entry) => entry.role === ICT_EXPERIENCE.role && entry.endDate === null)) {
    return 'Current role already present — left as it is.';
  }
  const legacy = work.find(
    (entry) =>
      entry.role === LEGACY_SEED.currentRole &&
      entry.summary === LEGACY_SEED.currentSummary &&
      entry.endDate === null,
  );
  if (legacy) {
    experiences.update(legacy.id, { ...ICT_EXPERIENCE, sortOrder: legacy.sortOrder });
    return `Current role replaced the seeded “${LEGACY_SEED.currentRole}” entry.`;
  }
  experiences.create({ ...ICT_EXPERIENCE, sortOrder: 0 });
  return 'Current role added at the top of the timeline (existing entries were not changed).';
}

/** Adds the six case studies ahead of the existing projects; existing slugs are kept. */
function addCaseStudies(projects: ProjectRepository): string {
  let added = 0;
  for (const project of ICT_PROJECTS) {
    if (projects.findBySlug(project.slug)) continue;
    // Sort order 0 with ascending ids: before everything seeded at 1 or more.
    projects.create({ ...project, sortOrder: 0 });
    added += 1;
  }
  return `${added} of ${ICT_PROJECTS.length} case-study projects added.`;
}

/** Adds the skills that are not already listed (compared by name, ignoring case). */
function mergeSkills(skills: SkillRepository): string {
  const existing = skills.findAll();
  const names = new Set(existing.map((skill) => skill.name.trim().toLowerCase()));
  const nextOrder = new Map<string, number>();
  for (const skill of existing) {
    nextOrder.set(
      skill.category,
      Math.max(nextOrder.get(skill.category) ?? 0, skill.sortOrder + 1),
    );
  }

  let added = 0;
  for (const skill of ICT_SKILLS) {
    if (names.has(skill.name.toLowerCase())) continue;
    const sortOrder = nextOrder.get(skill.category) ?? 0;
    skills.create({ ...skill, sortOrder });
    nextOrder.set(skill.category, sortOrder + 1);
    added += 1;
  }
  return `${added} skills added; ${ICT_SKILLS.length - added} were already listed.`;
}

/** Replaces the headline and bio only where they are still exactly what a seed wrote. */
function refreshProfile(profiles: ProfileRepository): string {
  const profile = profiles.get();
  if (!profile) return 'No profile yet.';
  const seededBios: Array<string | null> = [LEGACY_SEED.bio, HIGHLIGHTS_V1.bio];
  const headline =
    profile.headline === LEGACY_SEED.headline ? RESUME_PROFILE.headline : profile.headline;
  const bio = seededBios.includes(profile.bio) ? RESUME_PROFILE.bio : profile.bio;
  if (headline === profile.headline && bio === profile.bio) {
    return 'Profile headline and bio left as they are.';
  }
  profiles.upsert({ ...profile, headline, bio });
  return 'Profile headline and bio updated to lead with the current work.';
}
