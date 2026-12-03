# Deploying

The app is one long-lived Node process and one SQLite file. It expects to sit
behind a reverse proxy that terminates TLS. Two setups are covered:

- [Self-hosting behind an existing reverse proxy](#self-hosting-behind-an-existing-reverse-proxy)
  — a home server or any box that already runs Caddy, nginx or Traefik.
- [A single AWS instance with the bundled Caddy](#a-single-aws-instance-with-the-bundled-caddy)
  — a fresh VM with nothing in front.

The sections after those — [email](#email), [cost controls](#cost-controls),
[API key safety](#api-key-safety) and [operations](#operations) — apply to both.

## What the container needs

| Thing        | Value                                                                                   |
| ------------ | --------------------------------------------------------------------------------------- |
| Image        | Built from the `Dockerfile` (Node 22, multi-stage, runs as the non-root `node` user, uid 1000) |
| Port         | `3000` inside the container (plain HTTP)                                                |
| Volume       | `/app/data` — holds `portfolio.db` and its WAL files; the only path the app writes to   |
| Health check | `GET /healthz` → `200 {"status":"ok"}`, or `503` if the database is unreachable         |
| Shutdown     | Handles `SIGTERM`: stops accepting connections, closes the database, exits              |

Environment variables:

| Variable                   | Required          | Notes                                                                     |
| -------------------------- | ----------------- | ------------------------------------------------------------------------- |
| `SESSION_SECRET`           | yes               | 32+ random characters. The app refuses to start in production without it. |
| `APP_BASE_URL`             | yes               | The public `https://` origin, e.g. `https://portfolio.example.com`.       |
| `NODE_ENV`                 | set by Compose    | `production`                                                              |
| `TRUST_PROXY`              | set by Compose    | `true` = one proxy hop. Use `2` if a CDN sits in front of your proxy too. |
| `DATABASE_PATH`            | set by Compose    | `/app/data/portfolio.db`                                                  |
| `PORT`                     | set by Compose    | `3000`                                                                    |
| `INTERVIEW_APPROVER_EMAIL` | for the interview | Where access requests are sent (with console email: shown in the log).    |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | first seed only | Password must be 12+ characters; blank generates one and prints it once. |
| `ANTHROPIC_API_KEY`, `LLM_PROVIDER=anthropic` | optional | Without a key the interview answers from an offline stub at no cost. |
| `EMAIL_TRANSPORT=ses`, `SES_FROM_EMAIL`, `SES_REGION` | optional | Default is `console`: emails are written to the container log. |

`TRUST_PROXY` matters. Without it the app sees plain HTTP from the proxy and
will not set its `Secure` session cookie, so sign-in fails, and every visitor
shares the proxy's IP address for rate limiting. Set it to the number of
proxies actually in front of the app — a value that is too high lets clients
spoof their IP through `X-Forwarded-For`.

Generate a session secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

## Self-hosting behind an existing reverse proxy

### 1. Configure

On the server, clone the repository and create a `.env` file next to
`docker-compose.yml` (it is gitignored):

```ini
SESSION_SECRET=<generated above>
APP_BASE_URL=https://portfolio.example.com
INTERVIEW_APPROVER_EMAIL=you@example.com
ADMIN_USERNAME=<your choice>
ADMIN_PASSWORD=<12+ characters; remove this line after the first seed>
```

That is a complete configuration: the interview runs on the offline stub and
email goes to the log. Add `ANTHROPIC_API_KEY` and `LLM_PROVIDER=anthropic`
when you want the live model, and read [cost controls](#cost-controls) first.

### 2. Start the container

Pick the form that matches where your proxy runs.

**The proxy runs on the host** (installed natively). Publish the app on
loopback only, so the proxy can reach it and nothing else can:

```bash
docker compose -f docker-compose.yml -f docker-compose.host-proxy.yml up -d --build
```

The app is now on `127.0.0.1:3000`. Set `APP_BIND=127.0.0.1:8080` (or similar)
if that port is taken.

**The proxy runs in Docker.** Start the app without publishing any port, then
attach the proxy's container to this project's network and address the app as
`app:3000`:

```bash
docker compose up -d --build
docker network connect portfolio_default <your-proxy-container>
```

(`portfolio_default` is the network Compose creates when the checkout directory
is named `portfolio`; `docker network ls` shows the real name. Declaring it as
an external network in the proxy's own Compose file makes the attachment
permanent.)

### 3. Point the proxy at it

Caddy:

```caddyfile
portfolio.example.com {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000   # or app:3000 from inside Docker
}
```

Caddy sets `X-Forwarded-For` and `X-Forwarded-Proto` by default. For nginx, set
them explicitly:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

The app sends its own security headers (CSP, HSTS, frame and referrer
policies); the proxy does not need to add any. Responses are not streamed, so
no special timeout or buffering settings are required.

### 4. Seed the database (first start only)

```bash
docker compose exec app node dist/db/seed.js
```

This creates the admin account and sample content, and does nothing on a
database that already has them. Then remove `ADMIN_PASSWORD` from `.env`, sign
in at `/admin`, and replace the sample content with your own.

### 5. Check it

```bash
docker compose ps                                  # STATUS should read "healthy"
curl -fsS https://portfolio.example.com/healthz    # {"status":"ok"}
curl -sI https://portfolio.example.com/ | grep -i strict-transport-security
```

Then sign in at `/admin`. If the login form reloads without an error and
without signing you in, the session cookie was not set: check `TRUST_PROXY` and
that the proxy forwards `X-Forwarded-Proto: https`.

## A single AWS instance with the bundled Caddy

The simplest cloud fit is one small VM (Lightsail, or EC2 `t4g.small`) running
the app and the bundled Caddy, which obtains certificates automatically.

1. **Provision.** Ubuntu 22.04+, 1 GB+ RAM, inbound `80` and `443` open.
   Install Docker (`curl -fsSL https://get.docker.com | sh`) and clone the
   repository.
2. **DNS.** Create an `A` record for your domain pointing at the instance, and
   wait for it to resolve — Caddy needs it to issue the certificate.
3. **Configure.** Create `.env` as in [step 1 above](#1-configure).
4. **Start** the app with the Caddy profile:

   ```bash
   SITE_ADDRESS=portfolio.example.com docker compose --profile caddy up -d --build
   ```

5. **Seed** as in [step 4 above](#4-seed-the-database-first-start-only).

### Keeping the API key out of files (optional)

Rather than writing the Anthropic key into `.env`, store it in SSM Parameter
Store as a `SecureString` and give the instance's IAM role `ssm:GetParameter`
(and `kms:Decrypt`) on that one parameter:

```bash
aws ssm put-parameter --name /portfolio/anthropic_api_key --type SecureString --value 'sk-ant-...'
```

Compose's `env_file` only passes what is written in `.env`, so hand the key
through explicitly. Add this to the `app` service's `environment:` block in a
local override file:

```yaml
# docker-compose.override.yml (not committed)
services:
  app:
    environment:
      ANTHROPIC_API_KEY: ${ANTHROPIC_API_KEY}
      LLM_PROVIDER: anthropic
```

and export the value at deploy time:

```bash
export ANTHROPIC_API_KEY=$(aws ssm get-parameter --name /portfolio/anthropic_api_key \
  --with-decryption --query Parameter.Value --output text)
```

## Email

By default (`EMAIL_TRANSPORT=console`) nothing is sent: each message is written
to the container log. The interview still works — approve a request from the
review link in the log and pass the visitor their magic link yourself:

```bash
docker compose logs -f app
```

To send real email through AWS SES:

1. Verify a sender identity (a domain or a single address) in the SES console
   and set `SES_FROM_EMAIL` to it, with `SES_REGION` and `EMAIL_TRANSPORT=ses`.
2. Request production access. A new SES account is sandboxed and can only send
   to verified addresses, and invitations go to arbitrary requesters.
3. Give the app AWS credentials allowed to call `ses:SendEmail`: the instance
   role on AWS, or `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` in `.env`
   elsewhere (scope that IAM user to `ses:SendEmail` only).

If an email cannot be sent, the app rolls the request or approval back and says
so, rather than leaving a request the owner never hears about.

## Cost controls

With no API key the interview costs nothing. With one, these are enforced by
the app (defaults in brackets):

1. **Manual approval** — no model call happens until you approve a person.
2. **`INTERVIEW_MAX_TURNS`** [12] — questions per interview, claimed atomically.
3. **`LLM_MAX_TOKENS`** [400] — bounds every reply.
4. **`INTERVIEW_MAX_INPUT_CHARS`** [1500] and **`INTERVIEW_HISTORY_TURNS`** [8]
   — bound what is sent with each call.
5. **`INTERVIEW_SESSION_TTL_HOURS`** [48] — links expire.
6. **`INTERVIEW_MAX_CONCURRENT`** [4] — model calls in flight at once, and
   never more than one per interview.
7. **`LLM_TIMEOUT_MS`** [30000] — with a single retry.
8. **`INTERVIEW_DAILY_TOKEN_CAP`** [150000], **`_SESSION_CAP`** [10],
   **`_REQUEST_CAP`** [50] — global daily ceilings. The token cap is checked
   before each call, so it can be exceeded by at most the calls already in
   flight.
9. **Per-IP rate limits** on the request and message endpoints.
10. **Kill switch** — `INTERVIEW_ENABLED=false`, then restart the container.
11. **A spend limit on the key in the Anthropic Console.** This is the only
    control that sits outside the app. Set it.

`LLM_ROUTER=true` raises the cost per turn for questions it escalates to the
larger model. Leave it off unless you want that.

## API key safety

- The key reaches the app only as an environment variable. It is never in the
  image, the repository, the logs, or anything sent to a browser.
- `.env` is gitignored and excluded from the Docker build context. Keep it
  readable only by you (`chmod 600 .env`).
- If the key is ever exposed, revoke it in the Anthropic Console and issue a
  new one.

## Operations

```bash
docker compose logs -f app       # logs (console emails appear here)
docker compose ps                # health
docker compose exec app sh       # a shell in the container
```

Use the same `-f` / `--profile` flags you started the stack with.

**Upgrading.** Pull and rebuild; migrations run automatically on start.

```bash
git pull
docker compose up -d --build
```

If the release adds content (a new content pack), run the seed again after
the upgrade. It only adds what is missing and never overwrites what you have
edited in the admin panel:

```bash
docker compose exec app node dist/db/seed.js
```

Back up first if the release notes mention a migration — migrations only move
forward.

**Backups.** The database is the only state. It lives in the `app_data` volume
at `/app/data/portfolio.db`. Take a consistent copy while the app is running
with SQLite's online backup, then copy it out:

```bash
docker compose exec app node -e \
  "require('better-sqlite3')('/app/data/portfolio.db').backup('/app/data/backup.db').then(() => console.log('ok'))"
docker compose cp app:/app/data/backup.db "./portfolio-$(date +%F).db"
```

Do not copy `portfolio.db` directly while the app is running: in WAL mode the
most recent writes live in a separate `-wal` file.

**Restoring.** Stop the app, then copy the backup into the volume from a
one-off container (it runs as the app's own user, so the file ends up owned by
it), and start the app again:

```bash
docker compose stop app
docker compose run --rm --no-deps \
  -v "$PWD/portfolio-2026-01-01.db:/restore.db:ro" --entrypoint sh app -c \
  'rm -f /app/data/portfolio.db-wal /app/data/portfolio.db-shm && cp /restore.db /app/data/portfolio.db'
docker compose start app
```

**Using a bind mount instead of a named volume.** Replace `app_data:/app/data`
with a host path, and make that directory writable by uid 1000 (the `node`
user in the image): `sudo chown 1000:1000 /srv/portfolio/data`.

**Signing everyone out.** Change `SESSION_SECRET` and restart. Changing the
admin password in `/admin/account` signs out every other admin session.

**Scaling.** Run one instance. Rate limits, the login throttle and the
concurrency ceiling are held in process memory, and SQLite is a local file.
