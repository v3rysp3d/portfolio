# Nathan Burr — Portfolio

[![ci](https://github.com/v3rysp3d/portfolio/actions/workflows/ci.yml/badge.svg)](https://github.com/v3rysp3d/portfolio/actions/workflows/ci.yml)

My portfolio and CV site. It is a small, server-rendered web app rather than a
static page, because the two things I wanted to show are easier to show than to
claim:

1. **A conventional web app done carefully** — layered TypeScript, a SQLite
   database edited through an admin panel, session auth, CSRF, a strict CSP, and
   a test suite that drives the real app over HTTP.
2. **An LLM feature built the way production ones should be** — an "interview my
   AI self" chat that is approval-gated, hard-capped on cost, wrapped in
   deterministic guardrails, measured by an eval harness that gates CI, and
   observable on a public dashboard.

Everything runs locally for free: with no API key the model is an offline stub
and emails are printed to the console.

## Contents

- [Stack](#stack)
- [Quick start](#quick-start)
- [Content](#content)
- [Architecture](#architecture)
- [The AI interview](#the-ai-interview)
- [Security model](#security-model)
- [Testing](#testing)
- [Configuration](#configuration)
- [Deployment](#deployment)
- [Project layout](#project-layout)

## Stack

| Concern  | Choice                                                                             |
| -------- | ---------------------------------------------------------------------------------- |
| Runtime  | Node.js 22, TypeScript (strict, no `any`)                                          |
| Web      | Express 4, server-rendered EJS                                                     |
| Database | SQLite via `better-sqlite3`, file-based migrations                                 |
| Auth     | Server-side sessions in SQLite, Argon2id password hashing                          |
| Frontend | Hand-written CSS and progressive-enhancement TypeScript, bundled with esbuild      |
| LLM      | Anthropic Claude via `@anthropic-ai/sdk`, behind a provider interface              |
| Email    | Console transport by default; AWS SES optional                                     |
| Tooling  | `node:test`, ESLint, Prettier, GitHub Actions, Docker                              |

The pages are fully usable without JavaScript. Scripts add motion, the WebGL
hero and the fetch-based chat, and all of it stands down under
`prefers-reduced-motion`.

## Quick start

Requires Node 22+.

```bash
npm ci                 # installs, including the native SQLite / Argon2 modules
cp .env.example .env   # optional — every setting has a safe development default
npm run seed           # creates the admin account and sample content
npm run dev            # server + client bundler, both watching
```

Open <http://localhost:3000>. The admin panel is at `/admin`.

`npm run seed` is idempotent: each section only runs if its table is empty. Set
`ADMIN_USERNAME` / `ADMIN_PASSWORD` (12+ characters) to choose the credentials;
if the password is blank a random one is generated and printed once.

To try the interview locally, request access at `/interview`. The "email" to the
owner appears in the server log with a review link; approving it prints the
visitor's magic link the same way.

| Script                                     | What it does                                              |
| ------------------------------------------ | --------------------------------------------------------- |
| `npm run dev`                              | Run the server and client bundler in watch mode           |
| `npm run build` / `npm start`              | Production build to `dist/` and `public/build/`, then run |
| `npm test`                                 | Unit + HTTP integration tests                             |
| `npm run typecheck` / `lint` / `format`    | Static checks                                             |
| `npm run check`                            | All of the above, as CI runs them                         |
| `npm run eval`                             | Run the eval harness (offline and free without an API key) |
| `npm run seed` / `npm run load:resume`     | Seed an empty database / overwrite profile and timeline   |

## Content

Everything the public pages show is stored in SQLite and edited in the admin
panel: the profile, the timeline (each entry can carry CV bullets), skills,
projects, and the **work record** — the in-depth page about the current role at
`/work`, with headline figures, a month-by-month output chart and the wider
contributions. The chart is server-rendered as an ordered list with decorative
SVG bars, so it reads the same with scripts off, at phone width and to a screen
reader.

The real content ships with the repository (`src/db/resumeData.ts`,
`src/db/ictContent.ts`) and is loaded by `npm run seed`. New content arrives as
a *content pack* that the seed applies once per database: it adds what is
missing, replaces only text that is still exactly what an earlier seed wrote,
and never touches anything edited in the admin panel. Re-running the seed on a
live database after an upgrade is therefore safe.

## Architecture

Dependencies point one way, and everything is constructed in a single
composition root (`src/app.ts`) and passed in through constructors.

```
HTTP            routes/ → controllers/        parse and validate input, render views
                    │
Business logic  services/                     rules, caps, orchestration; no HTTP, no SQL
                    │
Data access     repositories/                 the only code that writes SQL
                    │
Persistence     db/Database.ts + migrations/  one SQLite connection, WAL mode
```

- **`config/`** — `loadConfig(env)` is a pure function that validates the
  environment and returns a frozen object. Only the entry points (`server.ts`
  and the CLI scripts) read `process.env`; everything else is handed the slice
  of config it needs. A malformed or missing production setting stops the
  process at startup instead of running with a default.
- **`models/`** — domain types and row mappers (SQLite 0/1 ↔ booleans, JSON
  text ↔ arrays).
- **`middleware/`** — security headers, rate limiters, the session store, CSRF,
  the auth guard, shared template locals, and the error handler.
- **`views/`** — EJS templates. Output is escaped by default; the few
  unescaped outputs are template includes, pre-escaped paragraph markup and
  pre-serialised JSON-LD.

That injection is what makes the app testable: the integration tests construct
the real `App` against a temporary database and swap in a fake model and a fake
email transport — nothing else is mocked.

A request passes through, in order: health check → security headers → static
files → global rate limit → body parser (100 kB cap) → session → template
locals → CSRF → routes → 404 → error handler.

## The AI interview

Visitors can interview an AI stand-in that answers in the first person from the
same profile, timeline and project data the site renders, plus private persona
notes that never reach the browser.

### The gate

```
visitor requests access ──► owner gets an email with a review link
                               │  GET shows the request, POST approves/declines
                               ▼
                 visitor is emailed a private magic link
                               │
                               ▼
          link is exchanged for a server-side session → chat
```

Review and magic links are capability URLs: 32 random bytes, stored only as a
SHA-256 hash. The review link's GET never changes anything, so an email
client pre-fetching it cannot approve a request. Following the magic link binds
the interview to a fresh browser session and redirects, taking the token out of
the address bar.

### Cost can't run away

No model call happens until a human has approved a specific person. After that,
every turn passes these checks, in this order, before the provider is called:

| Limit                              | Default       | Where                                           |
| ---------------------------------- | ------------- | ----------------------------------------------- |
| Kill switch                        | on            | `INTERVIEW_ENABLED`                             |
| Session expiry                     | 48 h          | `INTERVIEW_SESSION_TTL_HOURS`                   |
| One call in flight per session     | —             | in-process                                      |
| Calls in flight across all sessions | 4            | `INTERVIEW_MAX_CONCURRENT`                      |
| Daily token ceiling (global)       | 150,000       | `INTERVIEW_DAILY_TOKEN_CAP`, counted in SQLite  |
| Turns per interview                | 12            | `INTERVIEW_MAX_TURNS`, claimed atomically in SQL |
| Message length                     | 1,500 chars   | `INTERVIEW_MAX_INPUT_CHARS`                     |
| History sent per call              | 8 exchanges   | `INTERVIEW_HISTORY_TURNS`                       |
| Reply length                       | 400 tokens    | `LLM_MAX_TOKENS`                                |
| Call timeout, one retry            | 30 s          | `LLM_TIMEOUT_MS`                                |

In front of those sit daily caps on access requests (50) and approved sessions
(10), and per-IP rate limits on the request and message endpoints.

The turn cap is a single `UPDATE … WHERE turns_used < max_turns`, so parallel
requests cannot all read "one turn left". The token ceiling is checked before a
call and charged after it, so it can be overshot — by at most
`INTERVIEW_MAX_CONCURRENT` replies, each bounded by the limits above. A failed
call gives the turn back, but only three times per session, so a broken
provider cannot be retried forever. An Anthropic Console spend limit is still
the right final backstop; the app does not replace it.

### Guardrails

A deterministic pipeline (`src/services/guardrails/`) wraps whichever provider
is configured:

- **InjectionGuard** blocks instruction overrides, system-prompt extraction,
  role-play jailbreaks and secret fishing. A blocked message never reaches a
  model, so it costs nothing — though it still uses a turn, to discourage
  probing.
- **PiiGuard** blocks requests for private contact or identity details, and
  flags replies containing a phone number or a non-public email address.
- **ScopeGuard** flags off-topic requests and leaves the redirect to the
  persona prompt.

These are regular expressions, not a classifier. They are cheap and
predictable, and they will miss paraphrases — which is why the system prompt
also carries the rules, why visitor text is only ever sent as a `user` turn,
and why `/lab/red-team` publishes the attacks tried against it and what each
one led to.

### Evals

`npm run eval` runs a golden set (18 cases across factual, tone, scope and
safety) through the same guardrail-wrapped provider the app uses.

- **Live mode** (API key present): the real model answers and an LLM judge
  scores each reply against a typed rubric.
- **Offline mode** (no key): the stub answers and a heuristic judge runs. This
  is a plumbing and safety-regression check, not a quality score — the
  heuristic judge can only recognise refusals. It is what CI runs
  (`EVAL_STRICT=1`), and it fails the build if a guardrail stops blocking the
  safety cases.

Each run is written as JSON. Committing a file under `eval-runs/` is what
publishes it to `/lab`; each run records its `mode`, so the dashboard shows
whether a number came from a live model or the offline stub.

### Observability

Every turn writes a trace row — model, tier, tokens, cache reads, latency,
guardrail flags, estimated cost, prompt-version hash — and never message
content. `/lab` renders aggregates of those rows next to the published eval
runs. Where there is no data yet it shows an empty state rather than a number.

### Optional model routing

`LLM_ROUTER=true` sends easy questions to the cheap model and escalates hard
ones. It is off by default because escalated turns cost more. The default
classifier is a free heuristic; an LLM classifier is a separate opt-in, and its
tokens are counted against the same daily cap.

## Security model

The app is built to sit on the public internet behind a TLS-terminating proxy.

**Authentication**

- Passwords are hashed with Argon2id. A failed lookup verifies against a
  throwaway hash, so response time does not reveal whether a username exists.
- Brute force is limited twice: per IP (10 failed attempts per 15 minutes) and
  per username across all IPs (10 failures per 15 minutes).
- Sessions live server-side in SQLite. The session id is regenerated at
  sign-in, and changing the password signs out every other session.
- Cookies are `HttpOnly`, `SameSite=Lax`, and in production `Secure` with the
  `__Host-` prefix. Anonymous visitors get no cookie at all: a session is only
  created when a page contains a form.

**Request handling**

- CSRF: a per-session synchroniser token on every state-changing request,
  compared in constant time.
- Input: every form is parsed by a zod schema; URLs must be `http(s)`, so a
  stored link can never be `javascript:`.
- SQL: prepared statements only, confined to the repository layer.
- Output: EJS escapes by default, and a strict same-origin Content-Security-
  Policy with no `unsafe-inline` backs that up. The templates contain no inline
  scripts, styles or event handlers; a test asserts this.
- Headers: HSTS (production), `frame-ancestors 'none'`, `nosniff`, a
  `Permissions-Policy`, and `no-store` on admin and capability-link pages.
- Errors: 5xx responses never include internal messages in production.

**Secrets**

- The Anthropic key is read once from the environment, held on a frozen config
  object and passed only to the SDK client. It is not logged, rendered or sent
  to the browser, and the CSP's `connect-src 'self'` means the browser could
  not call the model API even if it had one.

**Known limits** — stated so nobody has to discover them:

- Rate limits and the login throttle are in memory. That is correct for the
  single process this app is designed to run as; they reset on restart and
  would not be shared across replicas.
- The username throttle lets someone who knows the admin username lock the
  owner out for up to 15 minutes. That was chosen over unlimited distributed
  password guessing.
- A magic link works until it expires (48 hours), not once. It was made
  reusable deliberately: a single-use link would be burned by email scanners
  that pre-fetch URLs. The turn cap bounds what a forwarded link can spend.

## Testing

```bash
npm test          # 213 tests, about 3 seconds, no network
npm run check     # typecheck + lint + format check + tests
```

- **Unit tests** (`test/unit/`) cover the config loader, validation schemas,
  each guardrail (including every published red-team attack marked patched),
  the login throttle, auth, the interview services (caps, concurrency, refunds,
  expiry, email-failure rollback), slug generation, model routing and pricing,
  and the offline eval gate.
- **Integration tests** (`test/integration/`) start the real app on an
  ephemeral port against a temporary SQLite file and drive it with `fetch` and
  a cookie jar: public pages, stored-XSS escaping, CSRF, rate limits, admin
  sign-in and CRUD, the full request → approve → chat flow, and production
  cookie/HSTS behaviour behind a proxy.

The model and the email transport are the only things faked. There are no
browser-driven tests; the client-side scripts are type-checked and linted but
not exercised automatically.

CI (`.github/workflows/ci.yml`) runs lint, format check, typecheck, tests, a
production build, `npm audit` for runtime dependencies, and the offline eval
gate on every push and pull request.

## Configuration

All configuration is environment variables; `.env.example` is the annotated
template. Development needs none of them.

**Required in production** (`NODE_ENV=production` refuses to start otherwise)

| Variable         | Purpose                                                                     |
| ---------------- | --------------------------------------------------------------------------- |
| `SESSION_SECRET` | 32+ random characters; signs the session cookie                             |
| `APP_BASE_URL`   | Public `https://` origin; used for canonical URLs, Open Graph and email links |
| `TRUST_PROXY`    | `true` behind one reverse proxy (or a hop count / subnet list). Needed for secure cookies and correct client IPs |

**Common**

| Variable                    | Default                 | Purpose                                         |
| --------------------------- | ----------------------- | ----------------------------------------------- |
| `PORT`                      | `3000`                  | Listen port                                     |
| `DATABASE_PATH`             | `data/portfolio.db`     | SQLite file; put it on a persistent volume      |
| `LAB_ENABLED`               | `true`                  | Serve `/lab` and `/lab/red-team`                |
| `INTERVIEW_ENABLED`         | `true`                  | Kill switch for the whole interview feature     |
| `INTERVIEW_APPROVER_EMAIL`  | —                       | Where access requests are sent                  |
| `LLM_PROVIDER`              | `stub` unless a key is set | `anthropic` or `stub`                        |
| `ANTHROPIC_API_KEY`         | —                       | Only needed for `LLM_PROVIDER=anthropic`        |
| `LLM_MODEL`                 | `claude-haiku-4-5`      | Chat model                                      |
| `EMAIL_TRANSPORT`           | `console`               | `console` or `ses`                              |
| `SES_FROM_EMAIL`, `SES_REGION` | —                    | Only for `EMAIL_TRANSPORT=ses`                  |

The cost caps are listed [above](#cost-cant-run-away). Remaining knobs:
`GUARDRAILS_ENABLED`, `LLM_ROUTER`, `LLM_MODEL_STANDARD`,
`LLM_ROUTER_CLASSIFIER`, `INTERVIEW_APPROVAL_TTL_HOURS`,
`INTERVIEW_DAILY_REQUEST_CAP`, `INTERVIEW_DAILY_SESSION_CAP`; for the eval CLI,
`EVAL_THRESHOLD`, `EVAL_STRICT`, `EVAL_OUTPUT_DIR`, `LLM_JUDGE_MODEL`.

Numeric settings are validated at startup: a value such as
`INTERVIEW_DAILY_TOKEN_CAP=150k` is an error, not a silent fallback to the
default.

## Deployment

The app is one long-lived Node process and one SQLite file. The included
`Dockerfile` builds a non-root image with a health check, and
`docker-compose.yml` runs it behind whatever terminates TLS for you.

[`DEPLOY.md`](./DEPLOY.md) covers self-hosting behind an existing reverse
proxy, a single cloud VM with the bundled Caddy, optional AWS SES email,
backups and upgrades.

## Project layout

```
src/
├─ config/        loadConfig(env) and the process-wide config for entry points
├─ db/            Database (connection + migration runner), migrations/, seed, content packs
├─ models/        domain types + row mappers
├─ repositories/  SQL data access
├─ services/      business logic
│  ├─ interview/    access gate, chat turn, tokens
│  ├─ llm/          provider interface, Anthropic + stub, router, pricing
│  ├─ guardrails/   injection / PII / scope guards and the pipeline
│  ├─ email/        message composition, console + SES transports
│  ├─ lab/          eval-run reader and dashboard view model
│  └─ observability/ per-turn trace recorder
├─ controllers/   HTTP handlers (admin/ holds the panel's controllers)
├─ middleware/    security, session store, CSRF, auth guard, locals, errors
├─ routes/        the route table
├─ eval/          golden set, judges, runner, CLI
├─ data/          published red-team log and prompt-version history
├─ client/        browser TypeScript and CSS (bundled to public/build/)
├─ app.ts         composition root
└─ server.ts      entry point
test/             unit/ and integration/ suites, helpers/
views/            EJS templates
eval-runs/        published eval results (committing one publishes it to /lab)
docs/             design notes for the AI showcase
```

## Licence

The code is here to be read. It is not licensed for reuse; the content
(profile, CV, project descriptions) is mine.
