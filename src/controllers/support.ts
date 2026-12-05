import type { Request, Response } from 'express';
import type { FlashKind } from '../types/session';
import { NotFoundError } from '../utils/errors';

/**
 * Small helpers shared by the controllers, so each one stays about its own
 * routes rather than about Express plumbing.
 */

/** Field name → message, as rendered next to form inputs. */
export type FormErrors = Record<string, string>;

export const NO_ERRORS: FormErrors = Object.freeze({});

/** Parses a positive integer route parameter, or responds 404. */
export function parseId(raw: string | undefined): number {
  if (!raw || !/^\d{1,15}$/.test(raw)) throw new NotFoundError();
  const id = Number(raw);
  if (id <= 0) throw new NotFoundError();
  return id;
}

/** Queues a one-shot message for the next page this browser session renders. */
export function flash(req: Request, type: FlashKind, message: string): void {
  req.session.flash = [...(req.session.flash ?? []), { type, message }];
}

/** A submitted HTML form body. Values are untrusted until a schema parses them. */
export function formBody(req: Request): Record<string, unknown> {
  const body: unknown = req.body;
  return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
}

/** A single string form field, or '' — repeated keys arrive as arrays and are ignored. */
export function textField(body: Record<string, unknown>, name: string): string {
  const value = body[name];
  return typeof value === 'string' ? value : '';
}

/** True when the caller asked for JSON (the chat's fetch client does). */
export function wantsJson(req: Request): boolean {
  return (req.get('accept') ?? '').includes('application/json');
}

/**
 * Issues a fresh session id, discarding the old session's contents. Called on
 * every privilege change (sign-in, magic-link entry) to defeat session fixation.
 */
export function regenerateSession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => (err ? reject(err) : resolve()));
  });
}

export function saveSession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.save((err) => (err ? reject(err) : resolve()));
  });
}

/** Identity of the session cookie, needed to clear it with matching attributes. */
export interface SessionCookie {
  name: string;
  secure: boolean;
}

/** Destroys the session and clears its cookie. */
export function destroySession(req: Request, res: Response, cookie: SessionCookie): Promise<void> {
  return new Promise((resolve) => {
    req.session.destroy(() => {
      res.clearCookie(cookie.name, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: cookie.secure,
      });
      resolve();
    });
  });
}
