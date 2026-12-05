import path from 'node:path';

/**
 * Project root, resolved relative to this compiled/transpiled file.
 *
 * This file lives at `src/config/env.ts` in development (run via tsx) and at
 * `dist/config/env.js` in production (run via node). In both cases `__dirname`
 * is two levels below the project root, so `../../` resolves to the root and the
 * `views/` + `public/` + `data/` directories are found identically in both modes.
 */
export const APP_ROOT = path.resolve(__dirname, '..', '..');

/** The slice of `process.env` the loader reads — a plain record keeps it pure. */
export type Env = Readonly<Record<string, string | undefined>>;

export type LlmProviderKind = 'anthropic' | 'stub';
export type EmailTransportKind = 'ses' | 'console';
export type RouterClassifierKind = 'heuristic' | 'llm';

/** Express "trust proxy" value: off, a hop count, or a subnet list. */
export type TrustProxySetting = false | number | string;

/** One fixed-window limiter: at most `limit` requests per `windowMs` per client IP. */
export type RateLimit = Readonly<{ windowMs: number; limit: number }>;

export type RateLimitConfig = Readonly<{
  /** Every dynamic request (static assets and the health check are exempt). */
  general: RateLimit;
  /** Failed sign-in attempts per IP. */
  login: RateLimit;
  /** Interview access requests per IP (each one emails the approver). */
  interviewRequest: RateLimit;
  /** Interview chat messages per IP (each one may call the model). */
  interviewMessage: RateLimit;
}>;

const MINUTE = 60_000;

export const DEFAULT_RATE_LIMITS: RateLimitConfig = Object.freeze({
  general: { windowMs: 15 * MINUTE, limit: 600 },
  login: { windowMs: 15 * MINUTE, limit: 10 },
  interviewRequest: { windowMs: 60 * MINUTE, limit: 3 },
  interviewMessage: { windowMs: 5 * MINUTE, limit: 12 },
});

/**
 * Configuration for the "Interview my AI self" feature. Every limit is tunable
 * here so cost can be capped tightly in production. The Anthropic API key is
 * read once and stored on this frozen object — it is NEVER logged or rendered.
 */
export type InterviewConfig = Readonly<{
  enabled: boolean;
  /** Absolute origin used to build links inside emails (no trailing slash). */
  appBaseUrl: string;
  /** Inbox that receives access-approval requests (the site owner). */
  approverEmail: string;

  // ── LLM ──
  llmProvider: LlmProviderKind;
  /** Server-only secret. Never logged, never sent to the client. */
  anthropicApiKey: string;
  llmModel: string;
  llmMaxTokens: number;
  /** Hard wall-clock limit for one model call. */
  llmTimeoutMs: number;
  /** Only the last N user/assistant turn-pairs are sent to the model. */
  historyTurns: number;

  // ── AI showcase (all default to zero extra spend) ──
  /** Deterministic (regex/heuristic) guardrails run before any model call. Free. */
  guardrailsEnabled: boolean;
  /** Haiku→Sonnet model router. OFF by default: escalated turns cost more. */
  routerEnabled: boolean;
  /** Escalation model used only when the router is enabled. */
  llmModelStandard: string;
  /** 'heuristic' is free; 'llm' adds one cheap classifier call per message. */
  routerClassifier: RouterClassifierKind;

  // ── Cost caps ──
  maxTurns: number;
  sessionTtlHours: number;
  approvalTtlHours: number;
  maxInputChars: number;
  /** Model calls allowed in flight at once, across all sessions. */
  maxConcurrentCalls: number;
  dailyRequestCap: number;
  dailySessionCap: number;
  dailyTokenCap: number;

  // ── Email ──
  emailTransport: EmailTransportKind;
  sesRegion: string;
  fromEmail: string;
}>;

export type AppConfig = Readonly<{
  nodeEnv: 'development' | 'production' | 'test';
  isProduction: boolean;
  port: number;
  databasePath: string;
  sessionSecret: string;
  trustProxy: TrustProxySetting;
  viewsDir: string;
  publicDir: string;
  /** Directory of committed eval-run JSON files that /lab publishes. */
  evalRunsDir: string;
  /** Absolute origin of the site (no trailing slash) — SEO + email links. */
  appBaseUrl: string;
  rateLimits: RateLimitConfig;
  lab: Readonly<{ enabled: boolean }>;
  interview: InterviewConfig;
}>;

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

/**
 * Parses an integer setting. A value that is present but malformed or below
 * `min` is a deployment mistake, so it fails fast instead of silently falling
 * back — a typo in a cost cap must never quietly become "no cap".
 */
function int(name: string, value: string | undefined, fallback: number, min: number): number {
  if (value === undefined || value.trim() === '') return fallback;
  const n = Number(value.trim());
  if (!Number.isInteger(n) || n < min) {
    throw new Error(`${name} must be an integer >= ${min}, got: "${value}"`);
  }
  return n;
}

/**
 * `TRUST_PROXY` → Express "trust proxy". `true` means exactly one proxy hop
 * (the reverse proxy in front of the app), a number means that many hops, and
 * anything else (e.g. "loopback, 172.16.0.0/12") is passed through as an
 * Express subnet list. There is deliberately no "trust everything" mode: that
 * would let any client spoof its IP and walk around the per-IP rate limits.
 */
function parseTrustProxy(value: string | undefined): TrustProxySetting {
  const raw = (value ?? '').trim();
  if (raw === '') return false;
  if (/^\d+$/.test(raw)) return Number(raw) === 0 ? false : Number(raw);
  const lower = raw.toLowerCase();
  if (['true', 'yes', 'on'].includes(lower)) return 1;
  if (['false', 'no', 'off'].includes(lower)) return false;
  return raw;
}

/** Validates `APP_BASE_URL` and normalises it to a bare origin (no path, no slash). */
function parseBaseUrl(raw: string | undefined, port: number, isProduction: boolean): string {
  const value = (raw ?? '').trim();
  if (value === '') {
    if (isProduction) {
      throw new Error('APP_BASE_URL must be set in production (e.g. https://example.com).');
    }
    return `http://localhost:${port}`;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`APP_BASE_URL is not a valid URL: "${value}"`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`APP_BASE_URL must be an http(s) URL, got: "${value}"`);
  }
  if (isProduction && url.protocol !== 'https:') {
    throw new Error(`APP_BASE_URL must use https in production, got: "${value}"`);
  }
  return url.origin;
}

/**
 * Loads, validates and freezes the application configuration from an
 * environment record. Pure: it reads nothing but its argument, so tests can
 * build any configuration they like. Fails fast with a descriptive error when a
 * production deployment is misconfigured, so insecure defaults can never reach
 * a public host.
 */
export function loadConfig(env: Env): AppConfig {
  const nodeEnv = env.NODE_ENV ?? 'development';
  if (nodeEnv !== 'development' && nodeEnv !== 'production' && nodeEnv !== 'test') {
    throw new Error(`NODE_ENV must be development, production or test, got: "${nodeEnv}"`);
  }
  const isProduction = nodeEnv === 'production';

  const port = int('PORT', env.PORT, 3000, 1);
  if (port > 65535) throw new Error(`PORT must be <= 65535, got: "${env.PORT}"`);

  const databasePath = env.DATABASE_PATH
    ? path.resolve(env.DATABASE_PATH)
    : path.join(APP_ROOT, 'data', 'portfolio.db');

  const sessionSecret = env.SESSION_SECRET ?? '';
  if (isProduction && (sessionSecret.length < 32 || sessionSecret.includes('change-me'))) {
    throw new Error(
      'SESSION_SECRET must be set to a strong (>= 32 char) random value in production. ' +
        "Generate one with: node -e \"console.log(require('crypto').randomBytes(48).toString('base64url'))\"",
    );
  }

  // SEO (canonical/sitemap/OG) and interview emails both build absolute links
  // from this origin, so production must declare it explicitly and use HTTPS.
  const appBaseUrl = parseBaseUrl(env.APP_BASE_URL, port, isProduction);

  return Object.freeze({
    nodeEnv,
    isProduction,
    port,
    databasePath,
    sessionSecret: sessionSecret || 'insecure-development-secret-do-not-use-in-production',
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    viewsDir: path.join(APP_ROOT, 'views'),
    publicDir: path.join(APP_ROOT, 'public'),
    evalRunsDir: path.join(APP_ROOT, 'eval-runs'),
    appBaseUrl,
    rateLimits: DEFAULT_RATE_LIMITS,
    lab: Object.freeze({ enabled: bool(env.LAB_ENABLED, true) }),
    interview: loadInterviewConfig(env, isProduction, appBaseUrl),
  });
}

/**
 * Builds the interview feature configuration. Defaults are deliberately
 * conservative so a fresh deploy is cheap and safe; tighten or loosen via env.
 *
 * Provider selection: explicit `LLM_PROVIDER` wins; otherwise the real
 * Anthropic provider is used when a key is present, falling back to the no-cost
 * stub (so the whole flow runs locally without an API key or any spend).
 */
function loadInterviewConfig(env: Env, isProduction: boolean, appBaseUrl: string): InterviewConfig {
  const enabled = bool(env.INTERVIEW_ENABLED, true);
  const anthropicApiKey = (env.ANTHROPIC_API_KEY ?? '').trim();

  const explicitProvider = (env.LLM_PROVIDER ?? '').trim().toLowerCase();
  if (explicitProvider !== '' && explicitProvider !== 'anthropic' && explicitProvider !== 'stub') {
    throw new Error(`LLM_PROVIDER must be "anthropic" or "stub", got: "${env.LLM_PROVIDER}"`);
  }
  const llmProvider: LlmProviderKind =
    explicitProvider !== '' ? explicitProvider : anthropicApiKey ? 'anthropic' : 'stub';

  // Fail fast if the live provider is selected without a key — but never echo
  // the key (or anything about it beyond its absence) in the error.
  if (enabled && llmProvider === 'anthropic' && !anthropicApiKey) {
    throw new Error(
      'Interview feature is enabled with LLM_PROVIDER=anthropic but ANTHROPIC_API_KEY is not set. ' +
        'Provide the key via the environment, or set LLM_PROVIDER=stub / INTERVIEW_ENABLED=false.',
    );
  }

  const emailTransportRaw = (env.EMAIL_TRANSPORT ?? '').trim().toLowerCase();
  if (emailTransportRaw !== '' && emailTransportRaw !== 'ses' && emailTransportRaw !== 'console') {
    throw new Error(`EMAIL_TRANSPORT must be "ses" or "console", got: "${env.EMAIL_TRANSPORT}"`);
  }
  const emailTransport: EmailTransportKind = emailTransportRaw === 'ses' ? 'ses' : 'console';

  const approverEmail = (env.INTERVIEW_APPROVER_EMAIL ?? '').trim();
  const fromEmail = (env.SES_FROM_EMAIL ?? approverEmail).trim();

  if (isProduction && enabled && emailTransport === 'ses' && (!fromEmail || !approverEmail)) {
    throw new Error(
      'Interview feature with EMAIL_TRANSPORT=ses requires SES_FROM_EMAIL and INTERVIEW_APPROVER_EMAIL.',
    );
  }

  const routerEnabled = bool(env.LLM_ROUTER, false);
  const routerClassifierRaw = (env.LLM_ROUTER_CLASSIFIER ?? 'heuristic').trim().toLowerCase();
  const routerClassifier: RouterClassifierKind =
    routerClassifierRaw === 'llm' ? 'llm' : 'heuristic';
  if (routerClassifier === 'llm' && (!routerEnabled || llmProvider !== 'anthropic')) {
    throw new Error(
      'LLM_ROUTER_CLASSIFIER=llm requires LLM_ROUTER=true and the anthropic provider — ' +
        'it adds a classifier call per message, so it must be an explicit opt-in.',
    );
  }

  return Object.freeze({
    enabled,
    appBaseUrl,
    approverEmail,
    llmProvider,
    anthropicApiKey,
    llmModel: (env.LLM_MODEL ?? 'claude-haiku-4-5').trim(),
    llmMaxTokens: int('LLM_MAX_TOKENS', env.LLM_MAX_TOKENS, 400, 1),
    llmTimeoutMs: int('LLM_TIMEOUT_MS', env.LLM_TIMEOUT_MS, 30_000, 1000),
    historyTurns: int('INTERVIEW_HISTORY_TURNS', env.INTERVIEW_HISTORY_TURNS, 8, 0),
    guardrailsEnabled: bool(env.GUARDRAILS_ENABLED, true),
    routerEnabled,
    llmModelStandard: (env.LLM_MODEL_STANDARD ?? 'claude-sonnet-4-6').trim(),
    routerClassifier,
    maxTurns: int('INTERVIEW_MAX_TURNS', env.INTERVIEW_MAX_TURNS, 12, 1),
    sessionTtlHours: int('INTERVIEW_SESSION_TTL_HOURS', env.INTERVIEW_SESSION_TTL_HOURS, 48, 1),
    approvalTtlHours: int('INTERVIEW_APPROVAL_TTL_HOURS', env.INTERVIEW_APPROVAL_TTL_HOURS, 168, 1),
    maxInputChars: int('INTERVIEW_MAX_INPUT_CHARS', env.INTERVIEW_MAX_INPUT_CHARS, 1500, 1),
    maxConcurrentCalls: int('INTERVIEW_MAX_CONCURRENT', env.INTERVIEW_MAX_CONCURRENT, 4, 1),
    dailyRequestCap: int('INTERVIEW_DAILY_REQUEST_CAP', env.INTERVIEW_DAILY_REQUEST_CAP, 50, 0),
    dailySessionCap: int('INTERVIEW_DAILY_SESSION_CAP', env.INTERVIEW_DAILY_SESSION_CAP, 10, 0),
    dailyTokenCap: int('INTERVIEW_DAILY_TOKEN_CAP', env.INTERVIEW_DAILY_TOKEN_CAP, 150_000, 0),
    emailTransport,
    sesRegion: (env.SES_REGION ?? env.AWS_REGION ?? 'us-east-1').trim(),
    fromEmail,
  });
}
