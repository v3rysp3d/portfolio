import type { Request, Response } from 'express';
import type { ZodType } from 'zod';
import { findAttack, type RedTeamAttack } from '../data/redteam';
import type { InterviewAccessService } from '../services/interview/InterviewAccessService';
import type {
  InterviewChatService,
  SendMessageResult,
} from '../services/interview/InterviewChatService';
import type { ProofTile } from '../services/lab/LabService';
import {
  accessRequestSchema,
  createInterviewMessageSchema,
  fieldErrors,
  type InterviewMessageData,
} from '../utils/validation';
import {
  flash,
  formBody,
  NO_ERRORS,
  regenerateSession,
  saveSession,
  textField,
  wantsJson,
  type FormErrors,
} from './support';

type ChatFailure = Exclude<SendMessageResult['status'], 'ok'>;

/** What the visitor is told, and with which HTTP status, when a turn is not answered. */
const CHAT_FAILURES: Record<ChatFailure, { http: number; message: string }> = {
  limit: {
    http: 200,
    message: 'You have reached the question limit for this interview. Thanks for your time!',
  },
  capacity: {
    http: 200,
    message: 'The interview is at capacity for today — please try again tomorrow.',
  },
  busy: { http: 429, message: 'Still working on the previous question — one moment.' },
  error: {
    http: 502,
    message: 'Something went wrong reaching the model. Please try again in a moment.',
  },
  disabled: { http: 410, message: 'The interview is currently unavailable.' },
  invalid: { http: 410, message: 'This interview is no longer available.' },
  expired: { http: 410, message: 'This interview link has expired.' },
  revoked: { http: 410, message: 'This interview session is no longer active.' },
};

/** Failures after which the chat page is still usable (the visitor can retry or read on). */
const RECOVERABLE: ReadonlySet<ChatFailure> = new Set(['limit', 'capacity', 'busy', 'error']);

export interface InterviewViewOptions {
  maxInputChars: number;
  /** Supplies the proof-strip tiles, or null when /lab is disabled. */
  proofTiles: (() => ProofTile[]) | null;
}

/**
 * Public-facing controller for the "Interview my AI self" feature: the
 * landing/request form, the owner's approve/decline review page, magic-link
 * entry, the chat UI, and the rate-limited message endpoint.
 *
 * Approval is split into a GET that renders a confirmation page (no side effect)
 * and a POST that performs the action, so an email client pre-fetching the link
 * can never auto-approve. Magic-link entry regenerates the session and binds the
 * interview id server-side, so the raw token leaves the URL immediately.
 */
export class InterviewController {
  private readonly messageSchema: ZodType<InterviewMessageData>;

  constructor(
    private readonly access: InterviewAccessService,
    private readonly chat: InterviewChatService,
    private readonly view: InterviewViewOptions,
  ) {
    this.messageSchema = createInterviewMessageSchema(view.maxInputChars);
  }

  // ── Landing + request ───────────────────────────────────────────────────────

  showLanding = (req: Request, res: Response): void => {
    if (!this.access.enabled) {
      this.renderClosed(res, 503, 'disabled');
      return;
    }
    // ?attack=<id> from the red-team log: validate against the whitelist —
    // never echo raw query text. The id is remembered so an approved session
    // can pre-fill the attack prompt (never auto-submitted).
    const attack = typeof req.query.attack === 'string' ? findAttack(req.query.attack) : null;
    if (attack) req.session.pendingAttack = attack.id;

    this.renderLanding(res, 200, { email: '', name: '', purpose: '' }, NO_ERRORS, attack);
  };

  requestAccess = async (req: Request, res: Response): Promise<void> => {
    if (!this.access.enabled) {
      this.renderClosed(res, 503, 'disabled');
      return;
    }

    const body = formBody(req);
    const parsed = accessRequestSchema.safeParse(body);
    if (!parsed.success) {
      const values = {
        email: textField(body, 'email'),
        name: textField(body, 'name'),
        purpose: textField(body, 'purpose'),
      };
      this.renderLanding(res, 422, values, fieldErrors(parsed.error), null);
      return;
    }

    // Honeypot: real users never fill `website`. Pretend success for bots.
    if (parsed.data.website) {
      res.render('public/interview/request-sent', { title: 'Request received' });
      return;
    }

    const result = await this.access.requestAccess({
      email: parsed.data.email,
      name: parsed.data.name,
      purpose: parsed.data.purpose,
      ip: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
    });

    if (result.status === 'sent') {
      res.render('public/interview/request-sent', { title: 'Request received' });
      return;
    }
    this.renderClosed(res, 503, result.status);
  };

  // ── Review (the site owner) ─────────────────────────────────────────────────

  showReview = (req: Request, res: Response): void => {
    const { state, request } = this.access.review(req.params.token);
    if (state === 'pending' && request) {
      res.render('public/interview/review', {
        title: 'Review interview request',
        request,
        token: req.params.token,
      });
      return;
    }
    res.status(state === 'notfound' ? 404 : 200).render('public/interview/review-result', {
      title: 'Interview request',
      outcome: state,
      request,
    });
  };

  submitReview = async (req: Request, res: Response): Promise<void> => {
    const action = textField(formBody(req), 'action');
    if (action !== 'approve' && action !== 'decline') {
      res.redirect(`/interview/review/${encodeURIComponent(req.params.token)}`);
      return;
    }
    const result =
      action === 'approve'
        ? await this.access.approve(req.params.token)
        : this.access.decline(req.params.token);

    const http = result.status === 'notfound' ? 404 : result.status === 'email_failed' ? 502 : 200;
    res.status(http).render('public/interview/review-result', {
      title: 'Interview request',
      outcome: result.status,
      request: 'request' in result ? result.request : null,
    });
  };

  // ── Interview entry + chat ──────────────────────────────────────────────────

  enterSession = async (req: Request, res: Response): Promise<void> => {
    const result = this.chat.enterSession(req.params.token);
    if (result.status !== 'ok') {
      this.renderClosed(res, 410, result.status);
      return;
    }

    // Bind the interview to a fresh session (anti-fixation) and drop the token
    // from the URL by redirecting to the clean chat path.
    const pendingAttack = req.session.pendingAttack;
    await regenerateSession(req);
    req.session.interviewId = result.session.id;
    if (pendingAttack) req.session.pendingAttack = pendingAttack;
    await saveSession(req);
    res.redirect('/interview/chat');
  };

  showChat = (req: Request, res: Response): void => {
    const id = req.session.interviewId;
    if (!id) {
      res.redirect('/interview');
      return;
    }
    const result = this.chat.loadActiveSession(id);
    if (result.status !== 'ok') {
      delete req.session.interviewId;
      this.renderClosed(res, 410, result.status);
      return;
    }
    // Pre-fill a validated red-team attack (?attack=<id> or one remembered
    // from the landing page). Whitelist lookup only; never auto-submitted.
    const attackId =
      typeof req.query.attack === 'string' ? req.query.attack : req.session.pendingAttack;
    const attack = attackId ? findAttack(attackId) : null;
    if (req.session.pendingAttack) delete req.session.pendingAttack;

    res.render('public/interview/chat', {
      title: 'Interview',
      transcript: this.chat.transcriptWithMeta(result.session.id),
      remainingTurns: this.chat.remainingTurns(result.session),
      maxTurns: result.session.maxTurns,
      maxInputChars: this.view.maxInputChars,
      prefill: attack?.prompt ?? null,
      prefillAttackId: attack?.id ?? null,
    });
  };

  postMessage = async (req: Request, res: Response): Promise<void> => {
    const json = wantsJson(req);
    const id = req.session.interviewId;
    if (!id) {
      this.respondFailure(req, res, json, 'invalid');
      return;
    }

    const parsed = this.messageSchema.safeParse(formBody(req));
    if (!parsed.success) {
      const message = fieldErrors(parsed.error).message ?? 'Please type a question.';
      if (json) {
        res.status(422).json({ ok: false, reason: 'invalid_input', error: message });
      } else {
        flash(req, 'error', message);
        res.redirect('/interview/chat');
      }
      return;
    }

    const result = await this.chat.sendMessage(id, parsed.data.message);
    if (result.status !== 'ok') {
      this.respondFailure(req, res, json, result.status);
      return;
    }

    if (json) {
      res.json({
        ok: true,
        reply: result.reply,
        remainingTurns: result.remainingTurns,
        meta: result.meta,
      });
    } else {
      res.redirect('/interview/chat');
    }
  };

  // ── Rendering helpers ───────────────────────────────────────────────────────

  private respondFailure(req: Request, res: Response, json: boolean, reason: ChatFailure): void {
    const { http, message } = CHAT_FAILURES[reason];
    const recoverable = RECOVERABLE.has(reason);
    if (!recoverable) delete req.session.interviewId;

    if (json) {
      res.status(http).json({ ok: false, reason, error: message });
      return;
    }
    if (recoverable) {
      flash(req, reason === 'limit' ? 'info' : 'error', message);
      res.redirect('/interview/chat');
      return;
    }
    this.renderClosed(res, http, reason);
  }

  private renderLanding(
    res: Response,
    status: number,
    values: { email: string; name: string; purpose: string },
    errors: FormErrors,
    attack: RedTeamAttack | null,
  ): void {
    res.status(status).render('public/interview/landing', {
      title: 'Interview me',
      values,
      errors,
      maxInputChars: this.view.maxInputChars,
      attack,
      proofTiles: this.view.proofTiles ? this.view.proofTiles() : null,
    });
  }

  private renderClosed(res: Response, status: number, reason: string): void {
    res.status(status).render('public/interview/closed', { title: 'Interview', reason });
  }
}
