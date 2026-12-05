import type { Request, Response } from 'express';
import type { AuthService } from '../services/AuthService';
import { loginSchema } from '../utils/validation';
import {
  destroySession,
  flash,
  formBody,
  regenerateSession,
  saveSession,
  textField,
  type SessionCookie,
} from './support';

/** Handles admin sign-in and sign-out. */
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookie: SessionCookie,
  ) {}

  showLogin = (_req: Request, res: Response): void => {
    this.renderLogin(res, 200, '', null);
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const body = formBody(req);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      this.renderLogin(
        res,
        422,
        textField(body, 'username'),
        'Please enter your username and password.',
      );
      return;
    }

    const result = await this.auth.login(parsed.data.username, parsed.data.password);
    if (result.status === 'throttled') {
      res.set('Retry-After', String(result.retryAfterSeconds));
      this.renderLogin(
        res,
        429,
        parsed.data.username,
        'Too many failed attempts for this account. Please try again later.',
      );
      return;
    }
    if (result.status === 'invalid') {
      // Deliberately generic message — never reveal whether the username exists.
      this.renderLogin(res, 401, parsed.data.username, 'Invalid username or password.');
      return;
    }

    // Regenerate the session id on privilege change to defeat session fixation.
    await regenerateSession(req);
    req.session.user = result.user;
    flash(req, 'success', `Welcome back, ${result.user.username}.`);
    await saveSession(req);
    res.redirect('/admin');
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    await destroySession(req, res, this.cookie);
    res.redirect('/');
  };

  private renderLogin(res: Response, status: number, username: string, error: string | null): void {
    res.status(status).render('admin/login', {
      title: 'Admin sign in',
      values: { username },
      errors: error ? { _: error } : {},
    });
  }
}
