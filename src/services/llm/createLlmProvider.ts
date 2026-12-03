import type { InterviewConfig } from '../../config/env';
import { GuardrailPipeline } from '../guardrails/GuardrailPipeline';
import { InjectionGuard } from '../guardrails/InjectionGuard';
import { PiiGuard } from '../guardrails/PiiGuard';
import { ScopeGuard } from '../guardrails/ScopeGuard';
import { AnthropicProvider } from './AnthropicProvider';
import { HeuristicClassifier, LlmClassifier } from './DifficultyClassifier';
import { GuardedLlmProvider } from './GuardedLlmProvider';
import type { LlmProvider } from './LlmProvider';
import { ModelRouter } from './ModelRouter';
import { StubLlmProvider } from './StubLlmProvider';

/** The classifier answers with one word; cap its output accordingly. */
const CLASSIFIER_MAX_TOKENS = 8;

/** The production guardrail stack. The eval harness builds the same one. */
export function createGuardrailPipeline(publicEmail: string | null): GuardrailPipeline {
  return new GuardrailPipeline([new InjectionGuard(), new PiiGuard(publicEmail), new ScopeGuard()]);
}

/**
 * Builds the model stack from configuration, innermost first:
 *
 *   base provider (Anthropic, or the free offline stub)
 *     → optional Haiku→Sonnet router (off by default)
 *       → guardrail decorator (blocked input never reaches a model)
 *
 * Pass `base` to substitute the innermost provider — the test suite does, so it
 * can count calls and simulate failures without a network.
 */
export function createLlmProvider(
  cfg: InterviewConfig,
  publicEmail: string | null,
  base?: LlmProvider,
): LlmProvider {
  const useAnthropic = !base && cfg.llmProvider === 'anthropic';
  const anthropic = (model: string, maxTokens: number): AnthropicProvider =>
    new AnthropicProvider({
      apiKey: cfg.anthropicApiKey,
      model,
      maxTokens,
      timeoutMs: cfg.llmTimeoutMs,
    });

  let provider: LlmProvider =
    base ?? (useAnthropic ? anthropic(cfg.llmModel, cfg.llmMaxTokens) : new StubLlmProvider());

  if (useAnthropic && cfg.routerEnabled) {
    provider = new ModelRouter(
      provider,
      anthropic(cfg.llmModelStandard, cfg.llmMaxTokens),
      cfg.routerClassifier === 'llm'
        ? new LlmClassifier(anthropic(cfg.llmModel, CLASSIFIER_MAX_TOKENS))
        : new HeuristicClassifier(),
    );
  }

  return new GuardedLlmProvider(
    provider,
    createGuardrailPipeline(publicEmail),
    cfg.guardrailsEnabled,
  );
}
