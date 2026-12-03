# syntax=docker/dockerfile:1

# ── Stage 1: build ───────────────────────────────────────────────────────────
# Compiles TypeScript to dist/, bundles the client into public/build/, and
# builds the native modules (better-sqlite3, @node-rs/argon2). The build
# toolchain and dev dependencies exist only in this stage.
FROM node:22-bookworm-slim AS builder
WORKDIR /app

# node-gyp needs python3 + a C/C++ toolchain if a native dep has no prebuilt binary.
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build \
  && npm prune --omit=dev

# ── Stage 2: runtime ─────────────────────────────────────────────────────────
# Same base image as the builder, so the compiled native bindings are ABI-compatible.
FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    DATABASE_PATH=/app/data/portfolio.db

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/views ./views
COPY --from=builder /app/public ./public
COPY --from=builder /app/eval-runs ./eval-runs
COPY --from=builder /app/package.json ./package.json

# The SQLite database is the only thing the app writes. Mount a volume here;
# everything else in the image is owned by root and read-only to the app user.
RUN mkdir -p /app/data && chown -R node:node /app/data
VOLUME ["/app/data"]

# Run as the unprivileged `node` user (uid 1000).
USER node

EXPOSE 3000

# Asks the app itself: /healthz checks the process and its database.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

# Node runs as PID 1 and handles SIGTERM itself (graceful shutdown in server.ts).
CMD ["node", "dist/server.js"]
