import { App } from './app';
import { config } from './config';

const application = new App(config);

if (config.isProduction && config.trustProxy === false) {
  console.warn(
    '[server] NODE_ENV=production without TRUST_PROXY: session cookies are Secure, so sign-in ' +
      'only works if a TLS-terminating reverse proxy forwards X-Forwarded-Proto and ' +
      'TRUST_PROXY=true is set. See DEPLOY.md.',
  );
}

const server = application.instance.listen(config.port, () => {
  console.log(
    `[server] listening on port ${config.port} (env: ${config.nodeEnv}, ` +
      `interview: ${config.interview.enabled ? config.interview.llmProvider : 'disabled'}, ` +
      `email: ${config.interview.emailTransport})`,
  );
});

/** Close the HTTP server and the database cleanly on a termination signal. */
function shutdown(signal: string): void {
  console.log(`[server] ${signal} received — shutting down gracefully.`);
  server.close(() => {
    application.close();
    process.exit(0);
  });
  // Idle keep-alive connections would otherwise hold the server open.
  server.closeIdleConnections();
  // Hard-exit if connections don't drain promptly.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
