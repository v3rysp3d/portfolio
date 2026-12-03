import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig, type Env } from '../../src/config/env';

const STRONG_SECRET = 'x'.repeat(48);

const production: Env = {
  NODE_ENV: 'production',
  SESSION_SECRET: STRONG_SECRET,
  APP_BASE_URL: 'https://example.com',
};

describe('loadConfig', () => {
  it('gives safe, free defaults in development', () => {
    const config = loadConfig({});
    assert.equal(config.nodeEnv, 'development');
    assert.equal(config.port, 3000);
    assert.equal(config.appBaseUrl, 'http://localhost:3000');
    assert.equal(config.trustProxy, false);
    assert.equal(config.interview.llmProvider, 'stub');
    assert.equal(config.interview.emailTransport, 'console');
    assert.equal(config.interview.routerEnabled, false);
    assert.equal(config.interview.guardrailsEnabled, true);
  });

  it('is deeply frozen, so nothing can loosen a limit at runtime', () => {
    const config = loadConfig({});
    assert.ok(Object.isFrozen(config));
    assert.ok(Object.isFrozen(config.interview));
    assert.ok(Object.isFrozen(config.rateLimits));
  });

  describe('production fail-fast', () => {
    it('accepts a complete production environment', () => {
      const config = loadConfig(production);
      assert.equal(config.isProduction, true);
      assert.equal(config.appBaseUrl, 'https://example.com');
    });

    it('rejects a missing, short or placeholder session secret', () => {
      for (const secret of [undefined, 'short', `change-me-${'x'.repeat(40)}`]) {
        assert.throws(
          () => loadConfig({ ...production, SESSION_SECRET: secret }),
          /SESSION_SECRET/,
        );
      }
    });

    it('requires an https APP_BASE_URL', () => {
      assert.throws(() => loadConfig({ ...production, APP_BASE_URL: undefined }), /APP_BASE_URL/);
      assert.throws(
        () => loadConfig({ ...production, APP_BASE_URL: 'http://example.com' }),
        /https/,
      );
    });

    it('requires sender and approver addresses for SES, but not for console email', () => {
      assert.throws(() => loadConfig({ ...production, EMAIL_TRANSPORT: 'ses' }), /SES_FROM_EMAIL/);
      assert.doesNotThrow(() => loadConfig({ ...production, EMAIL_TRANSPORT: 'console' }));
    });
  });

  it('normalises APP_BASE_URL to a bare origin', () => {
    const config = loadConfig({ APP_BASE_URL: 'https://example.com/some/path/' });
    assert.equal(config.appBaseUrl, 'https://example.com');
    assert.throws(() => loadConfig({ APP_BASE_URL: 'not a url' }), /valid URL/);
    assert.throws(() => loadConfig({ APP_BASE_URL: 'ftp://example.com' }), /http\(s\)/);
  });

  it('rejects an unknown NODE_ENV', () => {
    assert.throws(() => loadConfig({ NODE_ENV: 'staging' }), /NODE_ENV/);
  });

  describe('TRUST_PROXY', () => {
    const cases: Array<[string | undefined, false | number | string]> = [
      [undefined, false],
      ['', false],
      ['false', false],
      ['0', false],
      ['true', 1],
      ['1', 1],
      ['2', 2],
      ['loopback, 172.16.0.0/12', 'loopback, 172.16.0.0/12'],
    ];
    for (const [raw, expected] of cases) {
      it(`${JSON.stringify(raw)} → ${JSON.stringify(expected)}`, () => {
        assert.equal(loadConfig({ TRUST_PROXY: raw }).trustProxy, expected);
      });
    }
  });

  describe('interview cost settings', () => {
    it('fails fast on a malformed cap instead of silently using the default', () => {
      assert.throws(() => loadConfig({ INTERVIEW_DAILY_TOKEN_CAP: '150k' }), /DAILY_TOKEN_CAP/);
      assert.throws(() => loadConfig({ INTERVIEW_MAX_TURNS: '-1' }), /MAX_TURNS/);
      assert.throws(() => loadConfig({ LLM_MAX_TOKENS: '0' }), /LLM_MAX_TOKENS/);
      assert.throws(() => loadConfig({ PORT: '99999' }), /PORT/);
    });

    it('allows a cap of zero as a way to close a gate', () => {
      assert.equal(loadConfig({ INTERVIEW_DAILY_SESSION_CAP: '0' }).interview.dailySessionCap, 0);
    });

    it('selects the live provider only when a key is present or it is asked for', () => {
      assert.equal(loadConfig({ ANTHROPIC_API_KEY: 'k' }).interview.llmProvider, 'anthropic');
      assert.equal(
        loadConfig({ ANTHROPIC_API_KEY: 'k', LLM_PROVIDER: 'stub' }).interview.llmProvider,
        'stub',
      );
      assert.throws(() => loadConfig({ LLM_PROVIDER: 'anthropic' }), /ANTHROPIC_API_KEY/);
      assert.throws(() => loadConfig({ LLM_PROVIDER: 'openai' }), /LLM_PROVIDER/);
    });

    it('never puts the key in an error message', () => {
      const key = 'sk-test-do-not-leak';
      try {
        loadConfig({ ANTHROPIC_API_KEY: key, LLM_ROUTER_CLASSIFIER: 'llm' });
        assert.fail('expected a configuration error');
      } catch (err) {
        assert.ok(!(err as Error).message.includes(key));
      }
    });

    it('makes the paid classifier an explicit double opt-in', () => {
      assert.throws(() => loadConfig({ LLM_ROUTER_CLASSIFIER: 'llm' }), /LLM_ROUTER=true/);
      const config = loadConfig({
        ANTHROPIC_API_KEY: 'k',
        LLM_ROUTER: 'true',
        LLM_ROUTER_CLASSIFIER: 'llm',
      });
      assert.equal(config.interview.routerClassifier, 'llm');
    });

    it('can be switched off entirely', () => {
      const config = loadConfig({ INTERVIEW_ENABLED: 'false', LLM_PROVIDER: 'anthropic' });
      assert.equal(config.interview.enabled, false);
    });
  });
});
