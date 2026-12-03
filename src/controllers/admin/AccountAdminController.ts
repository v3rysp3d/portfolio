import type { Request, Response } from 'express';
import type { AuthService } from '../../services/AuthService';
import type { ContentService } from '../../services/ContentService';
import type { ProfileService } from '../../services/ProfileService';
import type { ProjectService } from '../../services/ProjectService';
import { FieldValidationError } from '../../utils/errors';
import { fieldErrors, passwordChangeSchema, profileSchema } from '../../utils/validation';
import { flash, formBody, NO_ERRORS, type FormErrors } from '../support';

/** The admin dashboard, the single profile record, and the admin's own password. */
export class AccountAdminController {
  constructor(
    private readonly projects: ProjectService,
    private readonly profiles: ProfileService,
    private readonly content: ContentService,
    private readonly auth: AuthService,
  ) {}

  dashboard = (_req: Request, res: Response): void => {
    const allProjects = this.projects.listAll();
    res.render('admin/dashboard', {
      title: 'Dashboard',
      stats: {
        projects: allProjects.length,
        visibleProjects: allProjects.filter((p) => p.visible).length,
        experiences: this.content.listExperiences().length,
        skills: this.content.listSkills().length,
      },
      recentProjects: allProjects.slice(0, 5),
    });
  };

  // ── Profile ─────────────────────────────────────────────────────────────────

  profileForm = (_req: Request, res: Response): void => {
    const profile = this.profiles.getOrDefault();
    this.renderProfile(res, 200, {
      name: profile.name,
      headline: profile.headline,
      location: profile.location ?? '',
      email: profile.email ?? '',
      bio: profile.bio ?? '',
      githubUrl: profile.githubUrl ?? '',
      linkedinUrl: profile.linkedinUrl ?? '',
      websiteUrl: profile.websiteUrl ?? '',
      resumeUrl: profile.resumeUrl ?? '',
    });
  };

  updateProfile = (req: Request, res: Response): void => {
    const body = formBody(req);
    const parsed = profileSchema.safeParse(body);
    if (!parsed.success) {
      this.renderProfile(res, 422, body, fieldErrors(parsed.error));
      return;
    }
    this.profiles.update(parsed.data);
    flash(req, 'success', 'Profile updated.');
    res.redirect('/admin/profile');
  };

  // ── Account / password ──────────────────────────────────────────────────────

  accountForm = (_req: Request, res: Response): void => {
    this.renderAccount(res, 200);
  };

  changePassword = async (req: Request, res: Response): Promise<void> => {
    const parsed = passwordChangeSchema.safeParse(formBody(req));
    if (!parsed.success) {
      this.renderAccount(res, 422, fieldErrors(parsed.error));
      return;
    }
    const user = req.session.user;
    if (!user) {
      res.redirect('/admin/login');
      return;
    }
    try {
      // The returned session user carries the new credential version: this
      // browser stays signed in, every other session for the account is now stale.
      req.session.user = await this.auth.changePassword(
        user.id,
        parsed.data.currentPassword,
        parsed.data.newPassword,
      );
      flash(req, 'success', 'Password changed. Other signed-in sessions have been signed out.');
      res.redirect('/admin/account');
    } catch (err) {
      if (!(err instanceof FieldValidationError)) throw err;
      this.renderAccount(res, 422, err.fields);
    }
  };

  private renderProfile(
    res: Response,
    status: number,
    form: Record<string, unknown>,
    errors: FormErrors = NO_ERRORS,
  ): void {
    res.status(status).render('admin/profile', { title: 'Edit profile', form, errors });
  }

  private renderAccount(res: Response, status: number, errors: FormErrors = NO_ERRORS): void {
    res.status(status).render('admin/account', { title: 'Account', errors });
  }
}
