import type { InterviewConfig } from '../../config/env';
import type { InterviewRequest } from '../../models/InterviewRequest';
import type { InterviewRequestRepository } from '../../repositories/InterviewRequestRepository';
import type { InterviewSessionRepository } from '../../repositories/InterviewSessionRepository';
import type { InterviewUsageRepository } from '../../repositories/InterviewUsageRepository';
import { hoursFrom, isPast, systemClock, type Clock } from '../../utils/clock';
import type { EmailService } from '../email/EmailService';
import { hashToken, mintToken } from './tokens';

export interface RequestAccessInput {
  email: string;
  name: string | null;
  purpose: string | null;
  ip: string | null;
  userAgent: string | null;
}

export type RequestAccessResult =
  | { status: 'sent' }
  | { status: 'disabled' }
  | { status: 'capacity' }
  /** The approver could not be notified, so the request was not recorded. */
  | { status: 'unavailable' };

export type ReviewState = 'pending' | 'approved' | 'declined' | 'expired' | 'notfound';

export interface ReviewResult {
  state: ReviewState;
  request: InterviewRequest | null;
}

export type DecisionResult =
  | { status: 'approved' | 'declined'; request: InterviewRequest }
  | { status: 'already'; request: InterviewRequest }
  | { status: 'expired'; request: InterviewRequest }
  | { status: 'capacity'; request: InterviewRequest }
  /** The invite email failed; the request is pending again and can be retried. */
  | { status: 'email_failed'; request: InterviewRequest }
  | { status: 'notfound' };

const MAX_USER_AGENT_CHARS = 300;

/**
 * The access gate in front of the interview: request → owner review →
 * approve/decline. No model call can happen until a human has approved a
 * request here, and both the number of requests and the number of approved
 * sessions are capped per UTC day.
 *
 * Approval and magic links are capability tokens (see `tokens.ts`): the raw
 * value exists only in the email, the database stores a hash.
 */
export class InterviewAccessService {
  constructor(
    private readonly requests: InterviewRequestRepository,
    private readonly sessions: InterviewSessionRepository,
    private readonly usage: InterviewUsageRepository,
    private readonly email: EmailService,
    private readonly cfg: InterviewConfig,
    private readonly now: Clock = systemClock,
  ) {}

  get enabled(): boolean {
    return this.cfg.enabled;
  }

  async requestAccess(input: RequestAccessInput): Promise<RequestAccessResult> {
    if (!this.cfg.enabled) return { status: 'disabled' };
    if (this.usage.getToday().requestCount >= this.cfg.dailyRequestCap) {
      return { status: 'capacity' };
    }

    const token = mintToken();
    const request = this.requests.create({
      email: input.email,
      name: input.name,
      purpose: input.purpose,
      approvalTokenHash: token.hash,
      ip: input.ip,
      userAgent: input.userAgent ? input.userAgent.slice(0, MAX_USER_AGENT_CHARS) : null,
      expiresAt: hoursFrom(this.now(), this.cfg.approvalTtlHours),
    });
    // Counted before the email goes out: a failing transport must not turn the
    // endpoint into an uncapped retry loop.
    this.usage.addToday({ requestCount: 1 });

    try {
      await this.email.sendApprovalRequest({
        to: this.cfg.approverEmail,
        requesterEmail: request.email,
        requesterName: request.name,
        purpose: request.purpose,
        reviewUrl: `${this.cfg.appBaseUrl}/interview/review/${token.raw}`,
      });
    } catch (err) {
      // The approval link only ever exists in that email, so without it the
      // request could never be actioned. Drop it rather than leave a dead row.
      console.error('[interview] approval email failed:', describeError(err));
      this.requests.delete(request.id);
      return { status: 'unavailable' };
    }

    return { status: 'sent' };
  }

  /** Loads a request for the review page. */
  review(rawToken: string): ReviewResult {
    const request = this.requests.findByApprovalTokenHash(hashToken(rawToken));
    if (!request) return { state: 'notfound', request: null };
    if (request.status === 'pending' && isPast(request.expiresAt, this.now())) {
      this.requests.updateStatus(request.id, 'expired');
      return { state: 'expired', request };
    }
    return { state: request.status, request };
  }

  /** Approves a pending request: creates the session and emails the link. */
  async approve(rawToken: string): Promise<DecisionResult> {
    const request = this.requests.findByApprovalTokenHash(hashToken(rawToken));
    if (!request) return { status: 'notfound' };
    if (request.status !== 'pending') return { status: 'already', request };
    if (isPast(request.expiresAt, this.now())) {
      this.requests.updateStatus(request.id, 'expired');
      return { status: 'expired', request };
    }
    if (this.usage.getToday().sessionCount >= this.cfg.dailySessionCap) {
      return { status: 'capacity', request };
    }
    // Claim the request first so a double-submitted form creates one session.
    if (!this.requests.decide(request.id, 'approved')) return { status: 'already', request };

    const token = mintToken();
    const expiresAt = hoursFrom(this.now(), this.cfg.sessionTtlHours);
    const session = this.sessions.create({
      requestId: request.id,
      email: request.email,
      accessTokenHash: token.hash,
      maxTurns: this.cfg.maxTurns,
      expiresAt,
    });

    try {
      await this.email.sendInvite({
        to: request.email,
        interviewUrl: `${this.cfg.appBaseUrl}/interview/s/${token.raw}`,
        expiresAtLabel: `around ${new Date(expiresAt).toUTCString()}`,
        maxTurns: this.cfg.maxTurns,
      });
    } catch (err) {
      // Nobody holds the link, so the session is unusable: undo and let the
      // owner try again once email works.
      console.error('[interview] invite email failed:', describeError(err));
      this.sessions.delete(session.id);
      this.requests.reopen(request.id);
      return { status: 'email_failed', request };
    }

    this.usage.addToday({ sessionCount: 1 });
    return { status: 'approved', request };
  }

  /** Declines a pending request. */
  decline(rawToken: string): DecisionResult {
    const request = this.requests.findByApprovalTokenHash(hashToken(rawToken));
    if (!request) return { status: 'notfound' };
    if (!this.requests.decide(request.id, 'declined')) return { status: 'already', request };
    return { status: 'declined', request };
  }

  /** Most recent requests first — for the admin panel. */
  listRequests(limit = 100): InterviewRequest[] {
    return this.requests.findRecent(limit);
  }
}

/** Error text safe to log: the name and message only, never the object graph. */
export function describeError(err: unknown): string {
  return err instanceof Error ? `${err.name}: ${err.message}` : 'unknown error';
}
