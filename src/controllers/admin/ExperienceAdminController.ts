import type { Request, Response } from 'express';
import type { Experience } from '../../models/Experience';
import type { ContentService } from '../../services/ContentService';
import { NotFoundError } from '../../utils/errors';
import { experienceSchema, fieldErrors } from '../../utils/validation';
import { flash, formBody, NO_ERRORS, parseId, type FormErrors } from '../support';

/** Admin CRUD for the résumé timeline (work, education, certifications). */
export class ExperienceAdminController {
  constructor(private readonly content: ContentService) {}

  list = (_req: Request, res: Response): void => {
    res.render('admin/experience-index', {
      title: 'Manage experience',
      experiences: this.content.listExperiences(),
    });
  };

  newForm = (_req: Request, res: Response): void => {
    this.renderForm(res, 200, null, {
      kind: 'work',
      company: '',
      role: '',
      location: '',
      startDate: '',
      endDate: '',
      summary: '',
      highlights: '',
      url: '',
      sortOrder: this.content.nextExperienceSortOrder(),
    });
  };

  create = (req: Request, res: Response): void => {
    this.save(req, res, null);
  };

  editForm = (req: Request, res: Response): void => {
    const experience = this.require(req);
    this.renderForm(res, 200, experience, {
      kind: experience.kind,
      company: experience.company,
      role: experience.role,
      location: experience.location ?? '',
      startDate: experience.startDate ?? '',
      endDate: experience.endDate ?? '',
      summary: experience.summary ?? '',
      highlights: experience.highlights.join('\n'),
      url: experience.url ?? '',
      sortOrder: experience.sortOrder,
    });
  };

  update = (req: Request, res: Response): void => {
    this.save(req, res, this.require(req));
  };

  remove = (req: Request, res: Response): void => {
    const experience = this.require(req);
    this.content.deleteExperience(experience.id);
    flash(req, 'success', 'Experience deleted.');
    res.redirect('/admin/experience');
  };

  private save(req: Request, res: Response, existing: Experience | null): void {
    const body = formBody(req);
    const parsed = experienceSchema.safeParse(body);
    if (!parsed.success) {
      this.renderForm(res, 422, existing, body, fieldErrors(parsed.error));
      return;
    }
    if (existing) this.content.updateExperience(existing.id, parsed.data);
    else this.content.createExperience(parsed.data);
    flash(req, 'success', existing ? 'Experience updated.' : 'Experience added.');
    res.redirect('/admin/experience');
  }

  private require(req: Request): Experience {
    const experience = this.content.getExperience(parseId(req.params.id));
    if (!experience) throw new NotFoundError('Experience not found.');
    return experience;
  }

  private renderForm(
    res: Response,
    status: number,
    existing: Experience | null,
    form: Record<string, unknown>,
    errors: FormErrors = NO_ERRORS,
  ): void {
    res.status(status).render('admin/experience-form', {
      title: existing ? `Edit ${existing.role}` : 'New experience',
      mode: existing ? 'edit' : 'new',
      actionUrl: existing ? `/admin/experience/${existing.id}` : '/admin/experience',
      form,
      errors,
    });
  }
}
