import type { Request, Response } from 'express';
import type { InterviewConfig } from '../../config/env';
import type { InterviewSession } from '../../models/InterviewSession';
import type { InterviewAccessService } from '../../services/interview/InterviewAccessService';
import type { InterviewChatService } from '../../services/interview/InterviewChatService';
import { NotFoundError } from '../../utils/errors';
import { flash, parseId } from '../support';

/**
 * Admin views for monitoring the interview feature: a list of requests +
 * sessions with today's usage against the caps, a per-session transcript, and
 * the ability to revoke a live session.
 */
export class InterviewAdminController {
  constructor(
    private readonly access: InterviewAccessService,
    private readonly chat: InterviewChatService,
    private readonly cfg: InterviewConfig,
  ) {}

  list = (_req: Request, res: Response): void => {
    res.render('admin/interviews-index', {
      title: 'Interviews',
      nav: 'admin',
      requests: this.access.listRequests(),
      sessions: this.chat.listSessions(),
      usage: this.chat.todayUsage(),
      caps: {
        requests: this.cfg.dailyRequestCap,
        sessions: this.cfg.dailySessionCap,
        tokens: this.cfg.dailyTokenCap,
      },
      meta: {
        enabled: this.cfg.enabled,
        provider: this.cfg.llmProvider,
        model: this.cfg.llmModel,
        emailTransport: this.cfg.emailTransport,
        maxTurns: this.cfg.maxTurns,
      },
    });
  };

  detail = (req: Request, res: Response): void => {
    const session = this.require(req);
    res.render('admin/interview-detail', {
      title: `Interview #${session.id}`,
      nav: 'admin',
      session,
      transcript: this.chat.transcript(session.id),
    });
  };

  revoke = (req: Request, res: Response): void => {
    const session = this.require(req);
    this.chat.revokeSession(session.id);
    flash(req, 'success', `Interview #${session.id} revoked.`);
    res.redirect('/admin/interviews');
  };

  private require(req: Request): InterviewSession {
    const session = this.chat.getSession(parseId(req.params.id));
    if (!session) throw new NotFoundError('That interview could not be found.');
    return session;
  }
}
