import type { Request, Response } from 'express';
import type { Experience } from '../models/Experience';
import type { Profile } from '../models/Profile';
import type { ContentService } from '../services/ContentService';
import type { ProofTile } from '../services/lab/LabService';
import type { ProjectService } from '../services/ProjectService';
import { NotFoundError } from '../utils/errors';
import { buildPersonJsonLd, buildWebSiteJsonLd } from '../utils/seo';

/** How many projects the home page and CV show at most. */
const SELECTED_PROJECT_LIMIT = 6;

export interface PublicViewOptions {
  siteUrl: string;
  /** Supplies the proof-strip tiles, or null when /lab is disabled. */
  proofTiles: (() => ProofTile[]) | null;
}

/** Renders the public-facing pages: home, project index/detail, and the CV. */
export class PublicController {
  constructor(
    private readonly projects: ProjectService,
    private readonly content: ContentService,
    private readonly view: PublicViewOptions,
  ) {}

  home = (req: Request, res: Response): void => {
    const profile = res.locals.profile as Profile;
    res.render('public/home', {
      title: null, // home uses the site name as the document title
      canonicalUrl: `${this.view.siteUrl}/`,
      jsonLd: buildWebSiteJsonLd(profile, `${this.view.siteUrl}/`),
      selectedProjects: this.selectedProjects(),
      totalProjects: this.projects.listVisible().length,
      work: this.content.listByKind('work'),
      education: this.content.listByKind('education'),
      certifications: this.content.listByKind('certification'),
      skillGroups: this.content.listSkillGroups(),
      proofTiles: this.view.proofTiles ? this.view.proofTiles() : null,
      isAuthenticated: Boolean(req.session.user),
    });
  };

  projectsIndex = (_req: Request, res: Response): void => {
    res.render('public/projects', {
      title: 'Projects',
      description: "A selection of things I've designed, built and shipped.",
      canonicalUrl: `${this.view.siteUrl}/projects`,
      projects: this.projects.listVisible(),
    });
  };

  projectDetail = (req: Request, res: Response): void => {
    const project = this.projects.getBySlug(req.params.slug);

    // Hidden projects are visible only to a signed-in admin (handy for preview).
    if (!project || (!project.visible && !req.session.user)) {
      throw new NotFoundError('That project could not be found.');
    }

    res.render('public/project-detail', {
      title: project.title,
      description: project.summary,
      canonicalUrl: `${this.view.siteUrl}/projects/${project.slug}`,
      // A hidden project previewed by the admin must not be indexed.
      noindex: !project.visible,
      project,
    });
  };

  cv = (_req: Request, res: Response): void => {
    const profile = res.locals.profile as Profile;
    const work = this.content.listByKind('work');
    const education = this.content.listByKind('education');
    const skillGroups = this.content.listSkillGroups();

    res.render('public/cv', {
      title: 'CV',
      description: `Curriculum vitae of ${profile.name} — ${profile.headline}.`,
      canonicalUrl: `${this.view.siteUrl}/cv`,
      ogType: 'profile',
      jsonLd: buildPersonJsonLd(profile, work, education, `${this.view.siteUrl}/cv`),
      work,
      education,
      certifications: this.content.listByKind('certification'),
      skillGroups,
      selectedProjects: this.selectedProjects(),
      // Server-rendered stats (count-ups only decorate these numbers).
      stats: {
        yearsActive: yearsActive(work, new Date().getFullYear()),
        projectCount: this.projects.listVisible().length,
        skillCount: skillGroups.reduce((sum, group) => sum + group.skills.length, 0),
      },
    });
  };

  /** Featured projects, falling back to the first visible ones if none are flagged. */
  private selectedProjects() {
    const featured = this.projects.listFeatured();
    const pool = featured.length > 0 ? featured : this.projects.listVisible();
    return pool.slice(0, SELECTED_PROJECT_LIMIT);
  }
}

/**
 * Whole years since the earliest work entry began, or null if no entry has a
 * recognisable year. `startDate` is free text ("Apr 2022"), hence the regex.
 */
export function yearsActive(work: Experience[], currentYear: number): number | null {
  const years = work
    .map((entry) => Number((entry.startDate ?? '').match(/\b(19|20)\d{2}\b/)?.[0]))
    .filter((year) => Number.isFinite(year));
  if (years.length === 0) return null;
  return Math.max(1, currentYear - Math.min(...years));
}
