import type { DifficultyClassifier } from './DifficultyClassifier';
import type { LlmMessage, LlmProvider, LlmResult } from './LlmProvider';

/**
 * Routes each turn to the cheap tier (Haiku) by default and escalates hard
 * turns to the standard tier (Sonnet). Implements LlmProvider, so the chat
 * service is unchanged whether the router is on or off — it is OFF by default
 * (LLM_ROUTER=false) because escalated turns cost more.
 *
 * Tokens spent classifying are folded into the result, so usage accounting and
 * the daily cap see the whole cost of the turn, not just the answer.
 */
export class ModelRouter implements LlmProvider {
  readonly name = 'router';

  constructor(
    private readonly cheap: LlmProvider,
    private readonly standard: LlmProvider,
    private readonly classifier: DifficultyClassifier,
  ) {}

  async complete(system: string, messages: LlmMessage[]): Promise<LlmResult> {
    const classification = await this.classifier.classify(messages);
    const escalate = classification.difficulty === 'standard';
    const result = await (escalate ? this.standard : this.cheap).complete(system, messages);
    return {
      ...result,
      inputTokens: result.inputTokens + classification.inputTokens,
      outputTokens: result.outputTokens + classification.outputTokens,
      tier: escalate ? 'sonnet' : 'haiku',
    };
  }
}
