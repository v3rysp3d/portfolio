import dotenv from 'dotenv';
import { loadConfig, type AppConfig } from './env';

/**
 * The process-wide configuration, read once from the environment (plus an
 * optional local dotenv file in development). Only entry points import this —
 * `server.ts` and the CLI scripts. Everything else receives the slice of config
 * it needs through its constructor, which is what lets the test suite build an
 * app against a temporary database without touching `process.env`.
 */
dotenv.config();

export const config: AppConfig = loadConfig(process.env);
