import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';

import { App } from '../../src/app';
import { loadConfig, type AppConfig, type Env, type RateLimitConfig } from '../../src/config/env';
import { UserRepository } from '../../src/repositories/UserRepository';
import { AuthService } from '../../src/services/AuthService';
import { LoginThrottle } from '../../src/services/LoginThrottle';
import { Browser } from './Browser';
import { CapturingEmailTransport, FakeLlmProvider } from './fakes';

export const ADMIN = { username: 'admin', password: 'correct horse battery staple' } as const;

const UNLIMITED = { windowMs: 60_000, limit: 100_000 };

export interface TestAppOptions {
  /** Extra environment for `loadConfig` (e.g. `{ INTERVIEW_MAX_TURNS: '2' }`). */
  env?: Env;
  /** Rate limits are effectively off unless a test sets the one it is testing. */
  rateLimits?: Partial<RateLimitConfig>;
}

export interface TestApp {
  app: App;
  config: AppConfig;
  baseUrl: string;
  llm: FakeLlmProvider;
  email: CapturingEmailTransport;
  /** A fresh cookie jar pointed at this app. */
  browser(): Browser;
  /** A browser that has already signed in as the admin. */
  adminBrowser(): Promise<Browser>;
  close(): Promise<void>;
}

/**
 * Boots the real application — every middleware, route and migration — on an
 * ephemeral port against a throwaway SQLite file, with the two outbound
 * collaborators (model, email) replaced by in-memory fakes.
 */
export async function startTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-test-'));
  const config: AppConfig = {
    ...loadConfig({
      NODE_ENV: 'test',
      DATABASE_PATH: path.join(dir, 'test.db'),
      APP_BASE_URL: 'http://site.test',
      INTERVIEW_APPROVER_EMAIL: 'owner@site.test',
      LLM_PROVIDER: 'stub',
      ...options.env,
    }),
    rateLimits: {
      general: UNLIMITED,
      login: UNLIMITED,
      interviewRequest: UNLIMITED,
      interviewMessage: UNLIMITED,
      ...options.rateLimits,
    },
  };

  const llm = new FakeLlmProvider();
  const email = new CapturingEmailTransport();
  const app = new App(config, { llmProvider: llm, emailTransport: email });

  const auth = new AuthService(new UserRepository(app.database.connection), new LoginThrottle());
  await auth.ensureInitialAdmin(ADMIN.username, ADMIN.password);

  const server: Server = await new Promise((resolve) => {
    const listening = app.instance.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    app,
    config,
    baseUrl,
    llm,
    email,
    browser: () => new Browser(baseUrl),
    adminBrowser: async () => {
      const browser = new Browser(baseUrl);
      const res = await browser.submit('/admin/login', '/admin/login', { ...ADMIN });
      if (res.status !== 302) throw new Error(`admin sign-in failed with ${res.status}`);
      return browser;
    },
    close: async () => {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
