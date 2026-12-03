import type { ContentPackRepository } from '../repositories/ContentPackRepository';
import type { ExperienceRepository } from '../repositories/ExperienceRepository';
import type { ProfileRepository } from '../repositories/ProfileRepository';
import type { ProjectRepository } from '../repositories/ProjectRepository';
import type { SkillRepository } from '../repositories/SkillRepository';
import type { WorkRecordRepository } from '../repositories/WorkRecordRepository';
import type { SqliteConnection } from './Database';
import { ICT_EXPERIENCE, ICT_PROJECTS, ICT_SKILLS, ICT_WORK_RECORD } from './ictContent';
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

/** What the first version of the seed wrote, used to recognise unedited rows. */
export const LEGACY_SEED = {
  currentRole: 'AI Implementation Specialist',
  currentSummary:
    'Promoted to an intermediate-level role delivering AI-driven software-development solutions. ' +
    'Work includes autonomous AI agents built from the ground up, SAP integration, a ' +
    'Stripe-based e-commerce system that replaced Shopify, and custom-built replacements for ' +
    'Zendesk and Salesforce tooling.',
  bio:
    'I’m a software engineer based in Auckland, New Zealand. I graduated from Massey University in ' +
    '2025 with a Bachelor of Science in Computer Science, finishing my final year with an A− average.\n\n' +
    'Professionally I work on AI implementation for software-development solutions. In my own time I ' +
    'build across the stack — desktop and mobile apps, game mods, and systems software — in everything ' +
    'from TypeScript and Kotlin to Rust and C++. The projects below are all personal builds.',
} as const;

/** Applies every pack that has not been applied yet; returns a log of what changed. */
export function applyContentPacks(conn: SqliteConnection, repos: ContentRepositories): string[] {
  const log: string[] = [];
  if (repos.packs.isApplied(ICT_HIGHLIGHTS_PACK)) return log;

  conn.transaction(() => {
    log.push(...applyIctHighlights(repos));
    repos.packs.markApplied(ICT_HIGHLIGHTS_PACK);
  })();
  return log;
}

function applyIctHighlights(repos: ContentRepositories): string[] {
  return [
    addWorkRecord(repos.workRecords),
    setCurrentRole(repos.experiences),
    addCaseStudies(repos.projects),
    mergeSkills(repos.skills),
    refreshBio(repos.profiles),
  ];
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

/** Replaces the bio only if it is still word for word what the first seed wrote. */
function refreshBio(profiles: ProfileRepository): string {
  const profile = profiles.get();
  if (!profile || profile.bio !== LEGACY_SEED.bio) return 'Profile bio left as it is.';
  profiles.upsert({ ...profile, bio: RESUME_PROFILE.bio });
  return 'Profile bio updated to mention the current role.';
}
