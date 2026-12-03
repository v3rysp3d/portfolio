import type { Request, Response } from 'express';
import type { Project } from '../../models/Project';
import type { ProjectService } from '../../services/ProjectService';
import { FieldValidationError, NotFoundError } from '../../utils/errors';
import { fieldErrors, projectSchema } from '../../utils/validation';
import { flash, formBody, NO_ERRORS, parseId, type FormErrors } from '../support';

/**
 * Admin CRUD for projects. Each mutating action validates input, delegates to
 * the service, and on failure re-renders the form with field errors and the
 * submitted values — so nothing is lost on a typo.
 */
export class ProjectAdminController {
  constructor(private readonly projects: ProjectService) {}

  list = (_req: Request, res: Response): void => {
    res.render('admin/projects-index', {
      title: 'Manage projects',
      projects: this.projects.listAll(),
    });
  };

  newForm = (_req: Request, res: Response): void => {
    this.renderForm(res, 200, null, {
      slug: '',
      title: '',
      summary: '',
      description: '',
      role: '',
      period: '',
      techStack: '',
      category: '',
      repoUrl: '',
      demoUrl: '',
      imageUrl: '',
      featured: false,
      visible: true,
      sortOrder: this.projects.nextSortOrder(),
    });
  };

  create = (req: Request, res: Response): void => {
    this.save(req, res, null);
  };

  editForm = (req: Request, res: Response): void => {
    const project = this.require(req);
    this.renderForm(res, 200, project, {
      slug: project.slug,
      title: project.title,
      summary: project.summary,
      description: project.description,
      role: project.role ?? '',
      period: project.period ?? '',
      techStack: project.techStack.join(', '),
      category: project.category ?? '',
      repoUrl: project.repoUrl ?? '',
      demoUrl: project.demoUrl ?? '',
      imageUrl: project.imageUrl ?? '',
      featured: project.featured,
      visible: project.visible,
      sortOrder: project.sortOrder,
    });
  };

  update = (req: Request, res: Response): void => {
    this.save(req, res, this.require(req));
  };

  remove = (req: Request, res: Response): void => {
    const project = this.require(req);
    this.projects.delete(project.id);
    flash(req, 'success', `Project “${project.title}” deleted.`);
    res.redirect('/admin/projects');
  };

  /** Shared create/update path: `existing` is null when creating. */
  private save(req: Request, res: Response, existing: Project | null): void {
    const body = formBody(req);
    const parsed = projectSchema.safeParse(body);
    if (!parsed.success) {
      this.renderForm(res, 422, existing, body, fieldErrors(parsed.error));
      return;
    }
    try {
      const saved = existing
        ? this.projects.update(existing.id, parsed.data)
        : this.projects.create(parsed.data);
      flash(req, 'success', `Project “${saved.title}” ${existing ? 'updated' : 'created'}.`);
      res.redirect('/admin/projects');
    } catch (err) {
      // Domain-level failures (e.g. a duplicate slug) come back as field errors.
      if (!(err instanceof FieldValidationError)) throw err;
      this.renderForm(res, 422, existing, body, err.fields);
    }
  }

  private require(req: Request): Project {
    const project = this.projects.getById(parseId(req.params.id));
    if (!project) throw new NotFoundError('Project not found.');
    return project;
  }

  private renderForm(
    res: Response,
    status: number,
    existing: Project | null,
    form: Record<string, unknown>,
    errors: FormErrors = NO_ERRORS,
  ): void {
    res.status(status).render('admin/project-form', {
      title: existing ? `Edit ${existing.title}` : 'New project',
      mode: existing ? 'edit' : 'new',
      actionUrl: existing ? `/admin/projects/${existing.id}` : '/admin/projects',
      form,
      errors,
    });
  }
}
