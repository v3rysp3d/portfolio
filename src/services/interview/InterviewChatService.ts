import type { InterviewConfig } from '../../config/env';
import type {
  InterviewMessage,
  InterviewMessageWithMeta,
  MessageMeta,
} from '../../models/InterviewMessage';
import type { InterviewSession } from '../../models/InterviewSession';
import type { InterviewMessageRepository } from '../../repositories/InterviewMessageRepository';
import type { InterviewSessionRepository } from '../../repositories/InterviewSessionRepository';
import type {
  DailyUsage,
  InterviewUsageRepository,
} from '../../repositories/InterviewUsageRepository';
import { isPast, systemClock, type Clock } from '../../utils/clock';
import { hashPrompt } from '../../utils/promptHash';
import type { LlmMessage, LlmProvider, LlmResult } from '../llm/LlmProvider';
import type { TraceRecorder } from '../observability/TraceRecorder';
import type { PersonaService } from '../PersonaService';
import { describeError } from './InterviewAccessService';
import { hashToken } from './tokens';

export type SessionEntryResult =
  | { status: 'ok'; session: InterviewSession }
  | { status: 'invalid' }
  | { status: 'revoked' }
  | { status: 'expired' };

export type SendMessageResult =
  | { status: 'ok'; reply: string; remainingTurns: number; meta: MessageMeta }
  | { status: 'limit' }
  | { status: 'invalid' }
  | { status: 'expired' }
  | { status: 'revoked' }
  | { status: 'disabled' }
  | { status: 'capacity' }
  /** Another call is already in flight; nothing was consumed, retry shortly. */
  | { status: 'busy' }
  | { status: 'error' };

/** A failed model call hands its turn back at most this many times per session. */
const MAX_REFUNDED_FAILURES = 3;

const FALLBACK_REFUSAL =
  "I'd rather not answer that one — let's keep this to questions about my background and how I work. What would you like to know?";
const FALLBACK_EMPTY = "Sorry, I didn't catch that — could you rephrase?";

/**
 * Runs approved interview sessions: magic-link entry, the chat turn, and the
 * admin's monitoring views. Every limit that bounds model spend is enforced
 * here, in order, before the provider is called:
 *
 *  1. kill switch (`INTERVIEW_ENABLED`)
 *  2. the session is active and unexpired
 *  3. one call in flight per session, and a global in-flight ceiling
 *  4. the global daily token cap
 *  5. the per-session turn cap, claimed atomically in SQL
 *
 * Steps 3 and 5 are what make the caps hold under concurrent requests: a burst
 * of parallel posts cannot all read "one turn left" and all proceed. The token
 * cap is checked before the call and charged after it, so it can be overshot by
 * at most `maxConcurrentCalls` replies — each of which is bounded by
 * `llmMaxTokens` and the history window.
 */
export class InterviewChatService {
  private readonly busySessions = new Set<number>();
  private readonly refundedFailures = new Map<number, number>();
  private inFlight = 0;

  constructor(
    private readonly sessions: InterviewSessionRepository,
    private readonly messages: InterviewMessageRepository,
    private readonly usage: InterviewUsageRepository,
    private readonly persona: PersonaService,
    private readonly llm: LlmProvider,
    private readonly traces: TraceRecorder,
    private readonly cfg: InterviewConfig,
    private readonly now: Clock = systemClock,
  ) {}

  // ── Sessions ────────────────────────────────────────────────────────────────

  /** Validates a magic-link token and returns the session to bind. */
  enterSession(rawToken: string): SessionEntryResult {
    const session = this.sessions.findByAccessTokenHash(hashToken(rawToken));
    if (!session) return { status: 'invalid' };
    return this.gate(session);
  }

  /** Re-validates a session held in the browser session by id. */
  loadActiveSession(id: number): SessionEntryResult {
    const session = this.sessions.findById(id);
    if (!session) return { status: 'invalid' };
    return this.gate(session);
  }

  private gate(session: InterviewSession): SessionEntryResult {
    if (session.status === 'revoked') return { status: 'revoked' };
    if (session.status === 'expired' || isPast(session.expiresAt, this.now())) {
      if (session.status !== 'expired') this.sessions.updateStatus(session.id, 'expired');
      return { status: 'expired' };
    }
    return { status: 'ok', session };
  }

  remainingTurns(session: InterviewSession): number {
    return Math.max(0, session.maxTurns - session.turnsUsed);
  }

  transcript(sessionId: number): InterviewMessage[] {
    return this.messages.findBySession(sessionId);
  }

  /** Transcript with per-turn telemetry for the chat view's meta lines. */
  transcriptWithMeta(sessionId: number): InterviewMessageWithMeta[] {
    return this.messages.findBySessionWithMeta(sessionId);
  }

  // ── The chat turn ───────────────────────────────────────────────────────────

  async sendMessage(sessionId: number, userText: string): Promise<SendMessageResult> {
    if (!this.cfg.enabled) return { status: 'disabled' };

    const gate = this.loadActiveSession(sessionId);
    if (gate.status !== 'ok') return gate;
    const session = gate.session;

    if (this.busySessions.has(session.id) || this.inFlight >= this.cfg.maxConcurrentCalls) {
      return { status: 'busy' };
    }

    const today = this.usage.getToday();
    if (today.inputTokens + today.outputTokens >= this.cfg.dailyTokenCap) {
      return { status: 'capacity' };
    }

    if (!this.sessions.reserveTurn(session.id)) return { status: 'limit' };

    this.busySessions.add(session.id);
    this.inFlight += 1;
    try {
      return await this.runTurn(session, userText);
    } finally {
      this.busySessions.delete(session.id);
      this.inFlight -= 1;
    }
  }

  /** Calls the model for a turn that has already been reserved, then records it. */
  private async runTurn(session: InterviewSession, userText: string): Promise<SendMessageResult> {
    // Bounded history window keeps per-call input tokens predictable.
    const history: LlmMessage[] = this.messages
      .findRecentBySession(session.id, this.cfg.historyTurns * 2)
      .map((m) => ({ role: m.role, content: m.content }));
    const system = this.persona.buildSystemPrompt();

    let result: LlmResult;
    const startedAt = this.now();
    try {
      result = await this.llm.complete(system, [...history, { role: 'user', content: userText }]);
    } catch (err) {
      console.error('[interview] model call failed:', describeError(err));
      this.refundFailedTurn(session.id);
      return { status: 'error' };
    }
    const latencyMs = this.now() - startedAt;

    // Guard blocks return their own friendly refusal text; the generic one is
    // only for a bare model refusal with no message.
    const reply = result.text || (result.refused ? FALLBACK_REFUSAL : FALLBACK_EMPTY);
    const traceId = this.traces.record({
      sessionId: session.id,
      result,
      latencyMs,
      promptVersionHash: hashPrompt(system),
    });

    // Persist the completed turn and account for its cost. Guard-blocked turns
    // count too (0 tokens) — free probing is deliberately discouraged.
    this.messages.create({
      sessionId: session.id,
      role: 'user',
      content: userText,
      inputTokens: 0,
      outputTokens: 0,
    });
    this.messages.create({
      sessionId: session.id,
      role: 'assistant',
      content: reply,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      traceId,
    });
    this.sessions.addUsage(session.id, result.inputTokens, result.outputTokens);
    this.usage.addToday({ inputTokens: result.inputTokens, outputTokens: result.outputTokens });

    return {
      status: 'ok',
      reply,
      // `session` was read before the turn was reserved.
      remainingTurns: Math.max(0, session.maxTurns - session.turnsUsed - 1),
      meta: {
        tier: result.tier ?? 'haiku',
        model: result.model,
        outputTokens: result.outputTokens,
        latencyMs,
        cacheReadTokens: result.cacheReadTokens,
        refused: result.refused,
        guardrailFlags: result.guardrailFlags ?? [],
      },
    };
  }

  /**
   * A failed call normally costs the visitor nothing, so the reserved turn is
   * handed back. But a call that timed out may still have been billed, so the
   * refunds are limited: after a few failures the turn stays spent, and a
   * persistently failing session runs out of turns instead of retrying forever.
   */
  private refundFailedTurn(sessionId: number): void {
    const refunded = this.refundedFailures.get(sessionId) ?? 0;
    if (refunded >= MAX_REFUNDED_FAILURES) return;
    this.refundedFailures.set(sessionId, refunded + 1);
    this.sessions.releaseTurn(sessionId);
  }

  // ── Admin ───────────────────────────────────────────────────────────────────

  listSessions(limit = 100): InterviewSession[] {
    return this.sessions.findRecent(limit);
  }

  getSession(id: number): InterviewSession | null {
    return this.sessions.findById(id);
  }

  revokeSession(id: number): void {
    this.sessions.updateStatus(id, 'revoked');
  }

  todayUsage(): DailyUsage {
    return this.usage.getToday();
  }
}
