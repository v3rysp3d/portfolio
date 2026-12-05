import type { Request, Response } from 'express';
import type { Skill } from '../../models/Skill';
import type { ContentService } from '../../services/ContentService';
import { NotFoundError } from '../../utils/errors';
import { fieldErrors, skillSchema } from '../../utils/validation';
import { flash, formBody, NO_ERRORS, parseId, type FormErrors } from '../support';

/** Admin CRUD for skills (grouped by category on the public site). */
export class SkillAdminController {
  constructor(private readonly content: ContentService) {}

  list = (_req: Request, res: Response): void => {
    res.render('admin/skills-index', {
      title: 'Manage skills',
      skillGroups: this.content.listSkillGroups(),
    });
  };

  newForm = (_req: Request, res: Response): void => {
    this.renderForm(res, 200, null, { name: '', category: '', sortOrder: 0 });
  };

  create = (req: Request, res: Response): void => {
    this.save(req, res, null);
  };

  editForm = (req: Request, res: Response): void => {
    const skill = this.require(req);
    this.renderForm(res, 200, skill, {
      name: skill.name,
      category: skill.category,
      sortOrder: skill.sortOrder,
    });
  };

  update = (req: Request, res: Response): void => {
    this.save(req, res, this.require(req));
  };

  remove = (req: Request, res: Response): void => {
    const skill = this.require(req);
    this.content.deleteSkill(skill.id);
    flash(req, 'success', 'Skill deleted.');
    res.redirect('/admin/skills');
  };

  private save(req: Request, res: Response, existing: Skill | null): void {
    const body = formBody(req);
    const parsed = skillSchema.safeParse(body);
    if (!parsed.success) {
      this.renderForm(res, 422, existing, body, fieldErrors(parsed.error));
      return;
    }
    if (existing) this.content.updateSkill(existing.id, parsed.data);
    else this.content.createSkill(parsed.data);
    flash(req, 'success', existing ? 'Skill updated.' : 'Skill added.');
    res.redirect('/admin/skills');
  }

  private require(req: Request): Skill {
    const skill = this.content.getSkill(parseId(req.params.id));
    if (!skill) throw new NotFoundError('Skill not found.');
    return skill;
  }

  private renderForm(
    res: Response,
    status: number,
    existing: Skill | null,
    form: Record<string, unknown>,
    errors: FormErrors = NO_ERRORS,
  ): void {
    res.status(status).render('admin/skill-form', {
      title: existing ? `Edit ${existing.name}` : 'New skill',
      mode: existing ? 'edit' : 'new',
      actionUrl: existing ? `/admin/skills/${existing.id}` : '/admin/skills',
      form,
      errors,
    });
  }
}
