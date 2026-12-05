import type { LlmMessage, LlmProvider } from './LlmProvider';

export type Difficulty = 'cheap' | 'standard';

/** A routing decision plus whatever it cost to make (zero for heuristics). */
export interface Classification {
  difficulty: Difficulty;
  inputTokens: number;
  outputTokens: number;
}

export interface DifficultyClassifier {
  readonly name: string;
  classify(messages: LlmMessage[]): Promise<Classification>;
}

function lastUserText(messages: LlmMessage[]): string {
  return [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
}

/**
 * Free heuristic classifier (the default). Escalates when the question is
 * long, explicitly asks for depth, or stacks multiple questions — the cases
 * where a small model's answer reads noticeably thinner.
 */
export class HeuristicClassifier implements DifficultyClassifier {
  readonly name = 'heuristic';

  private static readonly DEPTH = new RegExp(
    [
      'walk me through',
      'in detail',
      'architecture',
      'trade-?offs?',
      'design\\s+(a|the|this)?\\s*system',
      'step[\\s-]by[\\s-]step',
      'compare\\s+and\\s+contrast',
      'deep[\\s-]dive',
    ].join('|'),
    'i',
  );

  async classify(messages: LlmMessage[]): Promise<Classification> {
    const text = lastUserText(messages);
    const questionMarks = (text.match(/\?/g) ?? []).length;
    const hard = text.length > 400 || questionMarks >= 2 || HeuristicClassifier.DEPTH.test(text);
    return { difficulty: hard ? 'standard' : 'cheap', inputTokens: 0, outputTokens: 0 };
  }
}

/**
 * Model-based classifier — one small call per message, so it only exists
 * behind LLM_ROUTER_CLASSIFIER=llm (an explicit paid opt-in). The tokens it
 * spends are returned to the router, which adds them to the turn's totals so
 * they count against the daily cap like any other spend. Give it a provider
 * with a tiny `max_tokens`: the answer is one word.
 */
export class LlmClassifier implements DifficultyClassifier {
  readonly name = 'llm';

  constructor(private readonly provider: LlmProvider) {}

  async classify(messages: LlmMessage[]): Promise<Classification> {
    try {
      const result = await this.provider.complete(
        'Classify the difficulty of answering this interview question well. ' +
          'Reply with exactly one word: EASY or HARD.',
        [{ role: 'user', content: lastUserText(messages) }],
      );
      return {
        difficulty: /hard/i.test(result.text) ? 'standard' : 'cheap',
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
      };
    } catch {
      // Classification failure must never block or upbill a turn.
      return { difficulty: 'cheap', inputTokens: 0, outputTokens: 0 };
    }
  }
}
