import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { RateLimit, RateLimitConfig } from '../config/env';

/**
 * Security response headers via Helmet, including a strict Content-Security
 * Policy. Everything is same-origin: scripts, styles, and fonts are all
 * self-hosted (fonts vendored under public/fonts), so no third-party origin
 * appears anywhere in the policy — and with no `'unsafe-inline'`, injected
 * markup cannot run script even if an escaping bug slipped through.
 */
export function securityHeaders(isProduction: boolean): RequestHandler {
  const directives: Record<string, string[] | null> = {
    defaultSrc: ["'self'"],
    baseUri: ["'self'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'"],
    fontSrc: ["'self'"],
    // Project images may be hosted elsewhere (admin-supplied https URLs).
    imgSrc: ["'self'", 'data:', 'https:'],
    connectSrc: ["'self'"],
    objectSrc: ["'none'"],
    frameAncestors: ["'none'"],
    formAction: ["'self'"],
    // Enable in production; explicitly remove the Helmet default in development
    // so local http://localhost assets are never force-upgraded to https.
    upgradeInsecureRequests: isProduction ? [] : null,
  };

  const helmetMiddleware = helmet({
    contentSecurityPolicy: { useDefaults: true, directives },
    // HSTS only matters over HTTPS; production is assumed to sit behind TLS.
    hsts: isProduction ? { maxAge: 15_552_000, includeSubDomains: true } : false,
    frameguard: { action: 'deny' },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });

  return (req: Request, res: Response, next: NextFunction): void => {
    // The site uses none of these browser features; deny them outright.
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    );
    helmetMiddleware(req, res, next);
  };
}

/**
 * Marks a response as private and uncacheable. Used for everything behind a
 * login or a capability link (admin, interview review/chat), so neither a
 * shared proxy nor the back button can replay it.
 */
export function noStore(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store');
  next();
}

/**
 * Keeps capability URLs (approval and magic links carry their token in the
 * path) out of the Referer header and out of search indexes.
 */
export function privatePage(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
}

export interface RateLimiters {
  general: RequestHandler;
  login: RequestHandler;
  interviewRequest: RequestHandler;
  interviewMessage: RequestHandler;
}

/**
 * Per-IP rate limiters, built per app instance (so tests never share counters)
 * from the limits in config. They are speed bumps: the real cost backstops for
 * the interview are the approval gate and the daily caps in the database.
 */
export function createRateLimiters(limits: RateLimitConfig): RateLimiters {
  const limiter = (
    { windowMs, limit }: RateLimit,
    message: string,
    extra: { skipSuccessfulRequests?: boolean } = {},
  ): RequestHandler =>
    rateLimit({
      windowMs,
      limit,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      handler: (req, res) => {
        // The chat client posts with fetch and expects JSON back.
        if ((req.get('accept') ?? '').includes('application/json')) {
          res.status(429).json({ ok: false, reason: 'rate_limited', error: message });
          return;
        }
        res.status(429).type('text/plain').send(message);
      },
      ...extra,
    });

  return {
    general: limiter(limits.general, 'Too many requests. Please slow down and try again shortly.'),
    // Only failed attempts count, so a legitimate sign-in never eats the budget.
    login: limiter(limits.login, 'Too many login attempts. Please try again in a few minutes.', {
      skipSuccessfulRequests: true,
    }),
    interviewRequest: limiter(
      limits.interviewRequest,
      'Too many access requests. Please try again later.',
    ),
    interviewMessage: limiter(
      limits.interviewMessage,
      'You are sending messages too quickly. Please slow down.',
    ),
  };
}
