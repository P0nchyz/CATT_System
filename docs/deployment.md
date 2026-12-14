# Deployment

How CATT_System is built, configured and run. The repository ships a Docker image definition
(`Dockerfile`), a Compose file for local and demo use (`docker-compose.yml`) and a Caddy proxy
config (`infra/caddy/Caddyfile`). There is no automated deploy: CI only checks and builds.

## 1. Pieces

| Piece     | Image target  | What it does                                                                       |
| --------- | ------------- | ---------------------------------------------------------------------------------- |
| `api`     | `api`         | NestJS API, websocket (`/api/ws`), scheduled scanners. Port 3000.                  |
| `worker`  | `worker`      | pg-boss worker: sends the browser pushes. No port; heartbeat-file health.          |
| `web`     | `web`         | Nuxt server (SSR). Port 3000. Reaches the API at `NUXT_API_INTERNAL_BASE`.         |
| `migrate` | `migrate`     | One-shot `prisma migrate deploy`; must finish before the API starts.               |
| Postgres  | `postgres:18` | Data, sessions, and the pg-boss queue (schema `pgboss`).                           |
| S3        | SeaweedFS     | Files (PDFs, avatars). Any S3-compatible store works.                              |
| Proxy     | Caddy         | One public origin: `/api/*` to the API (including the websocket), the rest to web. |

The browser must see **one origin** (cookies and CSRF are same-origin). Do not expose `api` and
`web` on separate hosts.

**Run exactly one `api` instance.** The websocket registry (who is online, who has a tab in front)
and the scheduled scanners live in the API process. Several replicas would split the websocket
clients (live refresh and push suppression would miss people) and are not supported. The `worker`
may be scaled.

## 2. Configuration

Everything is environment variables (`apps/backend/src/config/env.schema.ts` validates them at
start; the process refuses to run with a bad value). Copy `.env.example` to `.env`.

Required in production:

| Variable                                                                              | Notes                                                                                                     |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                        | Postgres 18.                                                                                              |
| `CSRF_SECRET`, `SESSION_SECRET`, `ALTCHA_SECRET`                                      | Each `openssl rand -hex 32`, at least 32 characters. Different values.                                    |
| `S3_ENDPOINT` (omit for AWS), `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Bucket names: lowercase, digits, dots, hyphens.                                                           |
| `TRUST_PROXY_HOPS`                                                                    | Number of proxies in front of the API (1 behind Caddy). Needed for the real client IP (login throttling). |

Optional:

| Variable                                                 | Notes                                                                                                                                                                                                                                     |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | All three or none. Keys: `pnpm --filter @CATT_System/backend vapid`. Subject is the site URL (`https://...`), not a person. Without them there is no browser push (inbox and live refresh still work). Browsers only allow push on HTTPS. |
| `S3_CREATE_BUCKET`                                       | Off by default in production: create the bucket yourself.                                                                                                                                                                                 |
| `SWAGGER_ENABLED`                                        | Off by default in production.                                                                                                                                                                                                             |
| `LOG_LEVEL`                                              | Default `info`.                                                                                                                                                                                                                           |

Must stay at their production defaults:

- `DEMO_CLOCK` unset or `false`. `true` lets personal_CATT move "today" (demos only).
- `COOKIE_SECURE` unset. Cookies are then `Secure` with the `__Host-` prefix and **require HTTPS**.
  `docker-compose.yml` sets it to `false` only so the stack works over plain HTTP on localhost.

For the web container: `NUXT_API_INTERNAL_BASE` (default in Compose `http://api:3000`).

`docker-compose.yml` contains development credentials (`CATT_System_dev`, `CATT_System_dev_secret`)
and publishes the Postgres and SeaweedFS ports. **Do not use it as is on a server.** For a real
deployment, copy it, replace those credentials, drop the `ports` of `postgres` and `seaweedfs`, drop
`COOKIE_SECURE: "false"`, and point Caddy at your domain (see section 4).

## 3. Build and first start

```bash
cp .env.example .env     # then set the three secrets (and VAPID, if wanted)
docker compose build
docker compose up -d postgres seaweedfs
docker compose run --rm migrate          # applies the migrations (also runs by itself before api)
docker compose up -d                     # api, worker, web, proxy
```

With the shipped Compose file the app is on <http://localhost:8080>.

Health: `GET /api/health/live` (process) and `GET /api/health/ready` (dependencies). The worker is
healthy while its heartbeat file is fresh.

### First administrator

There is no sign-up for personal_CATT. Create the first account from the API image:

```bash
docker compose run --rm -it api node dist/cli.js create
docker compose run --rm -it api node dist/cli.js help      # list, disable, enable, reset-password, unlock
```

Everything else is done from the app: personal_CATT creates profesores (invitation links) and
reviews alumno registrations.

### Sample data (demo only)

`pnpm db:seed` (or `node dist/seed.js` in a build that includes it) fills an **empty** database with
sample users, and refuses to run twice. Never on production data.

## 4. HTTPS

Edit `infra/caddy/Caddyfile` and replace `:80` with your domain; Caddy then gets and renews the
certificate by itself and the Compose `proxy` service needs ports 80 and 443 published:

```
catt.example.com {
	encode zstd gzip
	handle /api/* { reverse_proxy api:3000 }
	handle        { reverse_proxy web:3000 }
}
```

Websocket upgrades pass through `reverse_proxy` with no extra setting. If another proxy is used,
it must forward `/api/ws` as a websocket and set `X-Forwarded-For`.

## 5. Updating

1. Take a database backup (see below).
2. `git pull`, then `docker compose build`.
3. `docker compose up -d`: `migrate` runs first and the API only starts after it succeeds.

Migrations only move forward. A failed migration leaves the API stopped: fix it or restore the
backup. Migrations are plain SQL under `apps/backend/prisma/migrations`; a schema change must come
with its migration (CI checks that the two agree). Hand-written SQL (checks, partial indexes) is listed in `docs/migrations-custom-sql.md`; keep it when the migrations are squashed.

## 6. Backups

Two things hold state:

- Postgres: `docker compose exec postgres pg_dump -U <user> -Fc <db> > catt.dump`.
  Includes the job queue and sessions. Restore with `pg_restore` into an empty database.
- The S3 bucket (`catt-files`): copy it with your S3 tool. The database references files by id, so
  restore both from the same moment.

## 7. Git workflow and CI

- Branches: `dev` is where work lands, `master` is the release branch. Open a pull request from
  `dev` (or a feature branch) into `master`.
- `.github/workflows/ci.yml` runs on every pull request and on pushes to `master` and `dev`:
  1. **check**: build contracts, generate Prisma, `format:check`, `lint`, `typecheck`, unit tests.
  2. **e2e**: Postgres 18 and SeaweedFS as services, applies the migrations, runs the integration
     tests, then checks that `schema.prisma` and the migrations describe the same database.
  3. **docker**: builds the `api`, `worker`, `web` and `migrate` image targets (nothing is pushed).
- Run the same checks locally before pushing: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`,
  and `pnpm infra:test:up && pnpm --filter @CATT_System/backend test:e2e` for the integration tests.
- Recommended repository settings (GitHub, not versioned): protect `master` and require the three
  jobs above to pass before merging.
- Nothing is published or deployed by CI. Deploying is section 5, done by hand on the server.
