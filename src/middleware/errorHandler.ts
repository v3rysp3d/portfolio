import type { ErrorRequestHandler, NextFunction, Request, Response } from 'express';
import { HttpError } from '../utils/errors';

/** Converts any unmatched route into a 404 that flows to the error handler. */
export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(new HttpError(404, 'The page you are looking for does not exist.'));
}

const CLIENT_ERROR_MESSAGES: Record<number, string> = {
  400: 'That request could not be understood.',
  413: 'That request is too large.',
};

/**
 * Status and message for an error raised by Express or its body parsers
 * (oversized or malformed bodies carry a 4xx `status`). Their own messages can
 * describe internals, so a fixed message is used instead.
 */
function clientErrorFromLibrary(err: unknown): { status: number; message: string } | null {
  if (typeof err !== 'object' || err === null) return null;
  const status = (err as { status?: unknown }).status;
  if (typeof status !== 'number' || status < 400 || status > 499) return null;
  return { status, message: CLIENT_ERROR_MESSAGES[status] ?? 'Request error.' };
}

/**
 * Central error handler. Renders a friendly error page and — crucially for a
 * public deployment — never exposes stack traces or internal messages for 5xx
 * errors in production.
 */
export function createErrorHandler(isProduction: boolean): ErrorRequestHandler {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const known =
      err instanceof HttpError
        ? { status: err.status, message: err.message }
        : clientErrorFromLibrary(err);
    const status = known?.status ?? 500;

    if (status >= 500) {
      console.error('[error]', req.method, req.path, err);
    }

    const message =
      known && status < 500
        ? known.message
        : isProduction
          ? 'Something went wrong on our end. Please try again later.'
          : err instanceof Error
            ? err.message
            : String(err);

    if (res.headersSent) {
      res.end();
      return;
    }
    res.status(status);

    if ((req.get('accept') ?? '').includes('application/json')) {
      res.json({ ok: false, error: message });
      return;
    }

    // The error view itself failing must not crash the process.
    res.render(
      'error',
      { status, message, title: `Error ${status}`, noindex: true },
      (renderErr, html) => {
        if (renderErr) {
          res.type('text/plain').send(`Error ${status}: ${message}`);
          return;
        }
        res.send(html);
      },
    );
  };
}
