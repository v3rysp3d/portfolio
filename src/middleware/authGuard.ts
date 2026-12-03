import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AuthService } from '../services/AuthService';

/**
 * Blocks access to admin routes unless a user is signed in *and* their session
 * is still current — i.e. the account exists and its password has not changed
 * since the session was issued.
 */
export function createRequireAuth(auth: AuthService): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = req.session.user;
    if (user && auth.isSessionCurrent(user)) {
      next();
      return;
    }
    if (user) delete req.session.user;
    req.session.flash = [{ type: 'error', message: 'Please sign in to continue.' }];
    res.redirect('/admin/login');
  };
}

/** Sends already-authenticated users away from the login page. */
export function redirectIfAuthenticated(req: Request, res: Response, next: NextFunction): void {
  if (req.session.user) {
    res.redirect('/admin');
    return;
  }
  next();
}
