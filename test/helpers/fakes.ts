import { Database } from '../../src/db/Database';
import type { EmailMessage, EmailTransport } from '../../src/services/email/EmailTransport';
import type { LlmMessage, LlmProvider, LlmResult } from '../../src/services/llm/LlmProvider';

/** An in-memory database with every migration applied. */
export function memoryDatabase(): Database {
  return new Database(':memory:', { quiet: true });
}

/** A result with sensible defaults, for stubbing provider replies. */
export function llmResult(overrides: Partial<LlmResult> = {}): LlmResult {
  return {
    text: 'A grounded answer.',
    inputTokens: 100,
    outputTokens: 20,
    refused: false,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    model: 'fake',
    ...overrides,
  };
}

/**
 * A model provider that never leaves the process. It records every call, can
 * be told to fail, and can be held open (`hold()`/`release()`) so tests can
 * observe what the app does while a call is in flight.
 */
export class FakeLlmProvider implements LlmProvider {
  readonly name = 'fake';
  readonly calls: Array<{ system: string; messages: LlmMessage[] }> = [];
  reply: LlmResult = llmResult();
  /** The next N calls reject. */
  failures = 0;
  private gate: Promise<void> | null = null;
  private openGate: (() => void) | null = null;

  async complete(system: string, messages: LlmMessage[]): Promise<LlmResult> {
    this.calls.push({ system, messages });
    if (this.gate) await this.gate;
    if (this.failures > 0) {
      this.failures -= 1;
      throw new Error('simulated provider outage');
    }
    return this.reply;
  }

  /** Makes subsequent calls wait until `release()`. */
  hold(): void {
    this.gate = new Promise((resolve) => {
      this.openGate = resolve;
    });
  }

  release(): void {
    this.openGate?.();
    this.gate = null;
    this.openGate = null;
  }
}

/** Collects emails instead of sending them; can simulate a transport failure. */
export class CapturingEmailTransport implements EmailTransport {
  readonly name = 'capture';
  readonly sent: EmailMessage[] = [];
  failures = 0;

  async send(message: EmailMessage): Promise<void> {
    if (this.failures > 0) {
      this.failures -= 1;
      throw new Error('simulated email outage');
    }
    this.sent.push(message);
  }

  /** The most recent email, which must exist. */
  last(): EmailMessage {
    const message = this.sent.at(-1);
    if (!message) throw new Error('no email was sent');
    return message;
  }

  /** Extracts the path of the first link containing `marker` from the last email. */
  linkPath(marker: string): string {
    const match = this.last().text.match(new RegExp(`https?://[^\\s/]+(${marker}[\\w-]+)`));
    if (!match) throw new Error(`no ${marker} link in the last email`);
    return match[1];
  }
}

/** Resolves on the next macrotask — lets in-flight promises advance. */
export function tick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
