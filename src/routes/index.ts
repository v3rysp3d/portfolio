import express, { type RequestHandler, type Router } from 'express';
import type { AccountAdminController } from '../controllers/admin/AccountAdminController';
import type { ExperienceAdminController } from '../controllers/admin/ExperienceAdminController';
import type { InterviewAdminController } from '../controllers/admin/InterviewAdminController';
import type { ProjectAdminController } from '../controllers/admin/ProjectAdminController';
import type { SkillAdminController } from '../controllers/admin/SkillAdminController';
import type { WorkRecordAdminController } from '../controllers/admin/WorkRecordAdminController';
import type { AuthController } from '../controllers/AuthController';
import type { InterviewController } from '../controllers/InterviewController';
import type { LabController } from '../controllers/LabController';
import type { PublicController } from '../controllers/PublicController';
import type { SeoController } from '../controllers/SeoController';
import { redirectIfAuthenticated } from '../middleware/authGuard';
import { noStore, privatePage, type RateLimiters } from '../middleware/security';
import { asyncHandler } from '../utils/asyncHandler';

export interface ControllerSet {
  pub: PublicController;
  seo: SeoController;
  /** Null when /lab is disabled: its routes are then simply not mounted. */
  lab: LabController | null;
  /** Null when the interview is switched off: its public routes are then not mounted (404). */
  interview: InterviewController | null;
  auth: AuthController;
  account: AccountAdminController;
  projects: ProjectAdminController;
  experience: ExperienceAdminController;
  skills: SkillAdminController;
  workRecord: WorkRecordAdminController;
  interviewAdmin: InterviewAdminController;
}

export interface RouteGuards {
  requireAuth: RequestHandler;
  limit: RateLimiters;
}

/** The six conventional routes of an admin CRUD resource. */
interface CrudController {
  list: RequestHandler;
  newForm: RequestHandler;
  create: RequestHandler;
  editForm: RequestHandler;
  update: RequestHandler;
  remove: RequestHandler;
}

function mountCrud(router: Router, base: string, controller: CrudController): void {
  router.get(base, controller.list);
  router.get(`${base}/new`, controller.newForm);
  router.post(base, controller.create);
  router.get(`${base}/:id/edit`, controller.editForm);
  router.post(`${base}/:id`, controller.update);
  router.post(`${base}/:id/delete`, controller.remove);
}

/**
 * Builds the full route table. Public routes are open; everything under
 * `/admin` (except the login endpoints) is gated by `requireAuth`. CSRF
 * protection is applied app-wide before this router; rate limits per route.
 */
export function createRoutes(c: ControllerSet, guards: RouteGuards): Router {
  const router = express.Router();
  const { limit, requireAuth } = guards;

  // ── Crawler infrastructure ────────────────────────────────────────────────
  router.get('/robots.txt', c.seo.robots);
  router.get('/sitemap.xml', c.seo.sitemap);

  // ── Public site ───────────────────────────────────────────────────────────
  router.get('/', c.pub.home);
  router.get('/cv', c.pub.cv);
  router.get('/work', c.pub.work);
  router.get('/projects', c.pub.projectsIndex);
  router.get('/projects/:slug', c.pub.projectDetail);

  // ── AI engineering showcase ───────────────────────────────────────────────
  if (c.lab) {
    router.get('/lab', c.lab.index);
    router.get('/lab/red-team', c.lab.redTeam);
  }

  // ── Interview (AI persona) ────────────────────────────────────────────────
  const iv = c.interview;
  if (iv) {
    router.get('/interview', iv.showLanding);
    router.post('/interview/request', limit.interviewRequest, asyncHandler(iv.requestAccess));
    // Review = GET renders (no side effect) / POST acts — defeats email link prefetch.
    router.get('/interview/review/:token', privatePage, iv.showReview);
    router.post('/interview/review/:token', privatePage, asyncHandler(iv.submitReview));
    router.get('/interview/s/:token', privatePage, asyncHandler(iv.enterSession));
    router.get('/interview/chat', privatePage, iv.showChat);
    router.post(
      '/interview/message',
      limit.interviewMessage,
      privatePage,
      asyncHandler(iv.postMessage),
    );
  }

  // ── Authentication ────────────────────────────────────────────────────────
  router.get('/admin/login', noStore, redirectIfAuthenticated, c.auth.showLogin);
  router.post(
    '/admin/login',
    limit.login,
    noStore,
    redirectIfAuthenticated,
    asyncHandler(c.auth.login),
  );

  // ── Admin panel (auth required, never cached) ─────────────────────────────
  const admin = express.Router();
  admin.use(noStore, requireAuth);

  admin.post('/logout', asyncHandler(c.auth.logout));
  admin.get('/', c.account.dashboard);

  mountCrud(admin, '/projects', c.projects);
  mountCrud(admin, '/experience', c.experience);
  mountCrud(admin, '/skills', c.skills);

  admin.get('/work-record', c.workRecord.form);
  admin.post('/work-record', c.workRecord.update);
  admin.post('/work-record/delete', c.workRecord.remove);

  admin.get('/profile', c.account.profileForm);
  admin.post('/profile', c.account.updateProfile);
  admin.get('/account', c.account.accountForm);
  admin.post('/account/password', asyncHandler(c.account.changePassword));

  // Interviews (monitoring + revoke)
  admin.get('/interviews', c.interviewAdmin.list);
  admin.get('/interviews/:id', c.interviewAdmin.detail);
  admin.post('/interviews/sessions/:id/revoke', c.interviewAdmin.revoke);

  router.use('/admin', admin);

  return router;
}
