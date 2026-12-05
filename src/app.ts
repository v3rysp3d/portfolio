import express, { type Express } from 'express';
import session from 'express-session';

import type { AppConfig } from './config/env';
import { Database } from './db/Database';

import { ExperienceRepository } from './repositories/ExperienceRepository';
import { InterviewMessageRepository } from './repositories/InterviewMessageRepository';
import { InterviewRequestRepository } from './repositories/InterviewRequestRepository';
import { InterviewSessionRepository } from './repositories/InterviewSessionRepository';
import { InterviewUsageRepository } from './repositories/InterviewUsageRepository';
import { ProfileRepository } from './repositories/ProfileRepository';
import { WorkRecordRepository } from './repositories/WorkRecordRepository';
import { ProjectRepository } from './repositories/ProjectRepository';
import { SessionRepository } from './repositories/SessionRepository';
import { SkillRepository } from './repositories/SkillRepository';
import { TraceRepository } from './repositories/TraceRepository';
import { UserRepository } from './repositories/UserRepository';

import { AuthService } from './services/AuthService';
import { ContentService } from './services/ContentService';
import { ConsoleEmailTransport } from './services/email/ConsoleEmailTransport';
import { EmailService } from './services/email/EmailService';
import type { EmailTransport } from './services/email/EmailTransport';
import { SesEmailTransport } from './services/email/SesEmailTransport';
import { InterviewAccessService } from './services/interview/InterviewAccessService';
import { InterviewChatService } from './services/interview/InterviewChatService';
import { EvalRunReader } from './services/lab/EvalRunReader';
import { LabService } from './services/lab/LabService';
import { createLlmProvider } from './services/llm/createLlmProvider';
import type { LlmProvider } from './services/llm/LlmProvider';
import { LoginThrottle } from './services/LoginThrottle';
import { TraceRecorder } from './services/observability/TraceRecorder';
import { PersonaService } from './services/PersonaService';
import { ProfileService } from './services/ProfileService';
import { WorkRecordService } from './services/WorkRecordService';
import { ProjectService } from './services/ProjectService';

import { AccountAdminController } from './controllers/admin/AccountAdminController';
import { ExperienceAdminController } from './controllers/admin/ExperienceAdminController';
import { InterviewAdminController } from './controllers/admin/InterviewAdminController';
import { ProjectAdminController } from './controllers/admin/ProjectAdminController';
import { WorkRecordAdminController } from './controllers/admin/WorkRecordAdminController';
import { SkillAdminController } from './controllers/admin/SkillAdminController';
import { AuthController } from './controllers/AuthController';
import { InterviewController } from './controllers/InterviewController';
import { LabController } from './controllers/LabController';
import { PublicController } from './controllers/PublicController';
import { SeoController } from './controllers/SeoController';
import type { SessionCookie } from './controllers/support';

import { createRequireAuth } from './middleware/authGuard';
import { csrfProtection } from './middleware/csrf';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler';
import { createLocalsMiddleware } from './middleware/locals';
import { createRateLimiters, securityHeaders } from './middleware/security';
import { SqliteSessionStore } from './middleware/SqliteSessionStore';
import { createRoutes, type ControllerSet } from './routes';
import { createAssetResolver } from './utils/clientAssets';

const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;
const YEAR_SECONDS = 365 * 24 * 60 * 60;

/**
 * Collaborators that talk to the outside world. Production leaves these unset
 * and they are built from config; the test suite passes fakes so no test ever
 * touches a network.
 */
export interface AppOverrides {
  /** Replaces the innermost model provider (guardrails still wrap it). */
  llmProvider?: LlmProvider;
  emailTransport?: EmailTransport;
}

/**
 * Application composition root. Wires the dependency graph
 * (database → repositories → services → controllers) and assembles the Express
 * middleware pipeline. Configuration comes in through the constructor and is
 * handed down in slices, so nothing below this file reads the environment or a
 * global — which keeps the layers swappable and the whole app testable.
 */
export class App {
  readonly instance: Express;
  readonly database: Database;
  private readonly sessionStore: SqliteSessionStore;

  constructor(
    private readonly config: AppConfig,
    overrides: AppOverrides = {},
  ) {
    this.database = new Database(config.databasePath, { quiet: config.nodeEnv === 'test' });
    const conn = this.database.connection;
    const interviewCfg = config.interview;

    // Repositories (data access)
    const interviewRequestRepo = new InterviewRequestRepository(conn);
    const interviewSessionRepo = new InterviewSessionRepository(conn);
    const interviewUsageRepo = new InterviewUsageRepository(conn);
    const traceRepo = new TraceRepository(conn);
    this.sessionStore = new SqliteSessionStore(new SessionRepository(conn));

    // Services (business logic)
    const projectRepo = new ProjectRepository(conn);
    const projectService = new ProjectService(projectRepo);
    const workRecordService = new WorkRecordService(new WorkRecordRepository(conn), projectRepo);
    const profileService = new ProfileService(new ProfileRepository(conn));
    const contentService = new ContentService(
      new ExperienceRepository(conn),
      new SkillRepository(conn),
    );
    const authService = new AuthService(new UserRepository(conn), new LoginThrottle());

    // Interview feature. The model stack and the email transport are chosen by
    // config: no API key → the free stub provider; no SES → emails go to stdout.
    const emailTransport =
      overrides.emailTransport ??
      (interviewCfg.emailTransport === 'ses'
        ? new SesEmailTransport(interviewCfg.sesRegion)
        : new ConsoleEmailTransport());
    const accessService = new InterviewAccessService(
      interviewRequestRepo,
      interviewSessionRepo,
      interviewUsageRepo,
      new EmailService(
        emailTransport,
        interviewCfg.fromEmail,
        () => profileService.getOrDefault().name,
      ),
      interviewCfg,
    );
    const chatService = new InterviewChatService(
      interviewSessionRepo,
      new InterviewMessageRepository(conn),
      interviewUsageRepo,
      new PersonaService(profileService, contentService, projectService, workRecordService),
      createLlmProvider(interviewCfg, profileService.getOrDefault().email, overrides.llmProvider),
      new TraceRecorder(traceRepo),
      interviewCfg,
    );

    // AI showcase: /lab reads committed eval runs + local traces (all free).
    const evalRunReader = new EvalRunReader(config.evalRunsDir);
    const labService = new LabService(
      evalRunReader,
      traceRepo,
      interviewUsageRepo,
      interviewCfg.routerEnabled,
    );
    const proofTiles = config.lab.enabled ? () => labService.proofTiles() : null;

    // Controllers (HTTP)
    const controllers: ControllerSet = {
      pub: new PublicController(projectService, contentService, workRecordService, {
        siteUrl: config.appBaseUrl,
        proofTiles,
      }),
      seo: new SeoController(
        projectService,
        workRecordService,
        config.appBaseUrl,
        config.lab.enabled,
        interviewCfg.enabled,
      ),
      lab: config.lab.enabled
        ? new LabController(labService, evalRunReader, config.appBaseUrl)
        : null,
      interview: interviewCfg.enabled
        ? new InterviewController(accessService, chatService, {
            maxInputChars: interviewCfg.maxInputChars,
            proofTiles,
          })
        : null,
      auth: new AuthController(authService, this.sessionCookie),
      account: new AccountAdminController(
        projectService,
        profileService,
        contentService,
        authService,
      ),
      projects: new ProjectAdminController(projectService),
      experience: new ExperienceAdminController(contentService),
      skills: new SkillAdminController(contentService),
      workRecord: new WorkRecordAdminController(workRecordService),
      interviewAdmin: new InterviewAdminController(accessService, chatService, interviewCfg),
    };

    this.instance = this.configure(controllers, profileService, authService);
  }

  /** Stops background timers and closes the database. */
  close(): void {
    this.sessionStore.close();
    this.database.close();
  }

  /**
   * In production the cookie uses the `__Host-` prefix, which browsers only
   * accept over HTTPS, for the exact host, with `Path=/` — so no sibling
   * subdomain and no plain-HTTP response can ever overwrite it.
   */
  private get sessionCookie(): SessionCookie {
    return this.config.isProduction
      ? { name: '__Host-sid', secure: true }
      : { name: 'sid', secure: false };
  }

  private configure(
    controllers: ControllerSet,
    profileService: ProfileService,
    authService: AuthService,
  ): Express {
    const { config } = this;
    const app = express();

    // Behind a reverse proxy, trust its X-Forwarded-* headers so secure cookies
    // and client-IP rate limiting see the real scheme and address.
    app.set('trust proxy', config.trustProxy);
    // Flat query strings only (?category=…): no nested-object parsing surface.
    app.set('query parser', 'simple');
    app.disable('x-powered-by');

    // Views (server-rendered EJS).
    app.set('view engine', 'ejs');
    app.set('views', config.viewsDir);

    // Liveness/readiness probe for the container runtime and the reverse proxy.
    // Mounted first: no session, no rate limit, nothing cached, nothing revealed.
    app.get('/healthz', (_req, res) => {
      const healthy = this.database.isHealthy();
      res
        .status(healthy ? 200 : 503)
        .set('Cache-Control', 'no-store')
        .json({ status: healthy ? 'ok' : 'unavailable' });
    });

    // Security headers + CSP for every response.
    app.use(securityHeaders(config.isProduction));

    // Static assets (served before sessions so they carry no session cost).
    // Build output is content-hashed, so it can be cached forever.
    app.use(
      '/build',
      express.static(`${config.publicDir}/build`, {
        index: false,
        ...(config.isProduction ? { maxAge: YEAR_SECONDS * 1000, immutable: true } : { maxAge: 0 }),
      }),
    );
    app.use(
      express.static(config.publicDir, { index: false, maxAge: config.isProduction ? '1d' : 0 }),
    );

    // Global rate limiting (after static, so assets aren't counted).
    const limit = createRateLimiters(config.rateLimits);
    app.use(limit.general);

    // Parse HTML form bodies only, with a small size cap.
    app.use(express.urlencoded({ extended: false, limit: '100kb', parameterLimit: 100 }));

    // Server-side sessions persisted in the same SQLite database. Nothing is
    // stored (and no cookie is sent) until a request actually needs a session.
    const cookie = this.sessionCookie;
    app.use(
      session({
        name: cookie.name,
        secret: config.sessionSecret,
        store: this.sessionStore,
        resave: false,
        saveUninitialized: false,
        rolling: true,
        cookie: {
          path: '/',
          httpOnly: true,
          sameSite: 'lax',
          secure: cookie.secure,
          maxAge: SESSION_MAX_AGE_MS,
        },
      }),
    );

    // Shared template locals (profile, flash, helpers, current user).
    app.use(
      createLocalsMiddleware(
        profileService,
        createAssetResolver(config.publicDir, config.isProduction),
        config.appBaseUrl,
        config.interview.enabled,
      ),
    );

    // CSRF protection — mints/validates the synchroniser token (needs session + body).
    app.use(csrfProtection);

    // Application routes.
    app.use(createRoutes(controllers, { requireAuth: createRequireAuth(authService), limit }));

    // 404 then centralised error handling (must be last).
    app.use(notFoundHandler);
    app.use(createErrorHandler(config.isProduction));

    return app;
  }
}
