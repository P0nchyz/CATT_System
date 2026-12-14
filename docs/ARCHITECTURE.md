# CATT_System: Architecture

Reverse-engineered from the code on branch `dev` (HEAD `b82d935`). Every claim cites a path; anything
not directly visible in code is labelled **Inferred**.

**Coverage.** Read in full or nearly: root config, `Dockerfile`, `docker-compose.yml`, CI, the Prisma
schema, backend bootstrap, security, events, realtime, scheduler, notification core, the protocolo
controller and the `submit` path, and the web core (`useApi`, `useAuth`, `useRealtime`, `useLive`,
middleware, layout). **Sampled:** the other 12 domain modules (method lists and module wiring only),
the 25 contract files (index and roles), and the Nuxt pages (one page read, others listed). **Skipped:**
`apps/backend/src/generated/` (gitignored Prisma output), individual e2e test bodies, `es.json`.

## 1. Executive summary

- CATT is a college system to register and track capstone projects ("protocolos") through format check,
  sinodal (reviewer) evaluation, dictamen, and the TT-I / TT-II / TT-R execution stages with grading.
- A pnpm monorepo: Nuxt 4 SSR app, a NestJS 12 REST API plus a pg-boss worker, and a shared Zod
  `contracts` package (`pnpm-workspace.yaml`).
- Backend is a modular monolith: one NestJS module per business capability under `src/domain`, shared
  infrastructure under `src/shared`, boundaries enforced by ESLint (`packages/config/eslint/node.mjs`).
- PostgreSQL (Prisma 7) is the only datastore (data, sessions, job queue); files go to S3-compatible storage.
- Cookie-session auth with CSRF, in-process domain events, websocket refresh, and Web Push. No email, SSO or LDAP.

## 2. Design guidelines and conventions

### 2.1 Backend (`apps/backend`)

| Area                      | Convention                                                                                                                                 | Evidence                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Layout                    | `src/domain/<module>` (business) and `src/shared/<module>` (cross-cutting); each folder exposes a public `index.ts`                        | `apps/backend/src/domain/protocolo/index.ts`, `apps/backend/src/shared/audit/index.ts`                                    |
| Layering                  | domain -> shared -> infra; shared never imports domain; outsiders import a module only through its `index.ts`                              | `packages/config/eslint/node.mjs:8-17`                                                                                    |
| Module shape              | `*.module.ts`, `*.controller.ts` (thin), `*.service.ts` (rules + Prisma), `*.errors.ts`; large domains split services by sub-flow          | `apps/backend/src/domain/protocolo/`                                                                                      |
| Validation                | Zod schemas from `@CATT_System/contracts`, called manually (`schema.parse(query)`) in controllers; there is no global `ValidationPipe`     | `apps/backend/src/domain/protocolo/protocolos.controller.ts:97`                                                           |
| Errors                    | Domain `*Error` classes mapped to `ApiHttpException`; one global filter emits RFC 7807-style `application/problem+json`                    | `apps/backend/src/shared/http/all-exceptions.filter.ts`                                                                   |
| Authz                     | Default-deny global `AuthGuard`; `@Public()`, `@AllowRestricted()`, `@Roles(...)`, `@CurrentUser()`; finer rules inside services           | `apps/backend/src/shared/security/auth.decorators.ts`, `apps/backend/src/domain/auth/auth.guard.ts`                       |
| Transactions              | Writes lock the row, run in one transaction, record an audit entry in the same transaction                                                 | `apps/backend/src/domain/protocolo/protocolo.service.ts:677-732`                                                          |
| Events                    | Services emit `DomainEvents` after commit via `events.transaction` / `queue`; listeners (websocket, notifications) are decoupled           | `apps/backend/src/shared/events/domain-events.ts`                                                                         |
| Extension by registration | Domains register notification rules, file-access rules, profile-visibility rules and scanners in their constructors                        | `apps/backend/src/domain/notification/notification.registry.ts`, `apps/backend/src/shared/scheduler/scheduler.service.ts` |
| Time                      | Business "today" comes only from `ClockService` (demo-movable); security timers use real time                                              | `apps/backend/src/shared/clock/clock.service.ts`                                                                          |
| Naming                    | Domain vocabulary in Spanish (`protocolo`, `sinodal`, `academia`, `canal`), infrastructure and code in English; DB `snake_case` via `@map` | `apps/backend/prisma/schema.prisma`                                                                                       |
| Config                    | One Zod env schema, validated at boot                                                                                                      | `apps/backend/src/config/env.schema.ts`                                                                                   |
| Tests                     | Unit `*.spec.ts` beside code; integration `test/*.e2e-spec.ts` against real Postgres and S3, serial                                        | `apps/backend/vitest.e2e.config.ts`                                                                                       |
| Style                     | Prettier, EditorConfig, ESM (`.js` import suffixes), strict TypeScript 6                                                                   | `.prettierrc`, `packages/config/tsconfig/`                                                                                |

### 2.2 Frontend (`apps/web`)

| Area          | Convention                                                                                                                    | Evidence                                                                             |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Structure     | Nuxt 4 `app/` directory: file-based `pages/`, one `layouts/default.vue`, `components/`, `composables/`, `utils/`              | `apps/web/app/`                                                                      |
| Route access  | Declared per page via `definePageMeta({ access, types })`; one global middleware enforces it                                  | `apps/web/app/middleware/auth.global.ts`, `apps/web/app/composables/useAuth.ts:3-13` |
| API access    | Single typed client `useApi()` over `$fetch`; the framework-free core is in `utils/api-client.ts` (unit tested)               | `apps/web/app/composables/useApi.ts`, `apps/web/app/utils/api-client.ts`             |
| Data fetching | `useAsyncData` per page, then manual `refresh()` after each mutation                                                          | `apps/web/app/pages/protocolo.vue:15-25`                                             |
| State         | `useState` for session, CSRF token and clock. Pinia is registered but no store is defined (grep for `defineStore` finds none) | `apps/web/nuxt.config.ts:10`, `apps/web/app/composables/useAuth.ts:30`               |
| Live updates  | One websocket per tab; `useLive(topics, reload)` debounces reloads and waits while the user types                             | `apps/web/app/composables/useRealtime.ts`, `apps/web/app/composables/useLive.ts`     |
| UI            | Tailwind CSS 4, plain semantic HTML, no component library                                                                     | `apps/web/package.json`, `apps/web/app/assets/css/main.css`                          |
| i18n          | `@nuxtjs/i18n`, Spanish only                                                                                                  | `apps/web/nuxt.config.ts:16-20`, `apps/web/i18n/locales/es.json`                     |
| Forms         | `useSubmit()` returns `pending`, `error`, `fieldErrors`                                                                       | `apps/web/app/composables/useSubmit.ts`                                              |
| Tests         | Only the API-client and error utilities are tested                                                                            | `apps/web/app/utils/api-client.spec.ts`, `apps/web/app/utils/api-error.spec.ts`      |

### 2.3 Shared (`packages/`)

`@CATT_System/contracts` holds Zod schemas and inferred types for every request/response, plus constants (`CSRF_HEADER`,
`SOCKET_PATH`, `MAX_ARCHIVO_BYTES`, roles). It compiles to `dist/` and both apps import the built output
(`packages/contracts/package.json`). `@CATT_System/config` holds shared tsconfig and ESLint presets.

## 3. High-level design

CATT is used by four account types (`USER_TYPES` in `packages/contracts/src/roles.ts`): `alumno` (student),
`profesor`, `personal_catt` (staff who run the process), `director_externo`. Within a protocolo a person also
acts in tracking roles (`TT_ROLES`): director, sinodal, profesor de seguimiento, profesor titular.

The browser talks to one public origin. A Caddy proxy sends `/api/*` (including the websocket at `/api/ws`) to the
NestJS API and everything else to the Nuxt server (`infra/caddy/Caddyfile`). Nuxt renders on the server and calls the
API over the internal network (`NUXT_API_INTERNAL_BASE`, `apps/web/app/composables/useApi.ts`). The API owns all
business rules, Postgres and the object store. A separate worker process sends browser pushes from a pg-boss queue.

Communication styles:

| From -> To            | How                                                                                             |
| --------------------- | ----------------------------------------------------------------------------------------------- |
| Browser -> Nuxt       | HTTP, server-rendered pages                                                                     |
| Browser / Nuxt -> API | REST JSON under `/api`, session cookie + CSRF header                                            |
| API -> Browser        | Websocket pushes of whitelisted events (`apps/backend/src/shared/realtime/realtime.gateway.ts`) |
| API -> Postgres       | Prisma with `@prisma/adapter-pg`; raw `pg` pool for sessions and pg-boss                        |
| API -> Worker         | pg-boss queue `notification.push` (`apps/backend/src/shared/event-bus/queues.ts`)               |
| Worker -> Browser     | Web Push (VAPID) via `web-push`; `apps/web/public/sw.js` displays it                            |
| API -> S3             | AWS SDK (`apps/backend/src/shared/storage/storage.service.ts`)                                  |
| Inside the API        | In-process `DomainEvents` pub/sub                                                               |

## 4. Architecture diagrams

### 4.1 System context

```mermaid
flowchart LR
  alumno([Alumno])
  profesor([Profesor / Sinodal / Titular])
  staff([Personal CATT])
  ext([Director externo])
  catt[CATT System]
  push[(Browser push services)]
  alumno --> catt
  profesor --> catt
  staff --> catt
  ext --> catt
  catt -- Web Push --> push
  push -. notifications .-> alumno
```

No other external system is integrated (no email, SSO, LDAP or university API appears in `apps/*/src` or the
`package.json` files).

### 4.2 Containers

```mermaid
flowchart TB
  B[Browser]
  P[Caddy proxy]
  W[Nuxt web SSR]
  A[NestJS api]
  K[NestJS worker]
  M[migrate one-shot]
  D[(PostgreSQL 18)]
  S[(S3 SeaweedFS)]
  C[contracts package]
  B --> P
  P -->|/*| W
  P -->|/api/*, ws| A
  W -->|internal HTTP| A
  A --> D
  A --> S
  K --> D
  M --> D
  C -.build-time.-> W
  C -.build-time.-> A
```

Sources: `docker-compose.yml`, `Dockerfile` (targets `api`, `worker`, `web`, `migrate`), `infra/caddy/Caddyfile`.
pg-boss lives inside Postgres (schema `pgboss`, `apps/backend/src/config/env.schema.ts`).

### 4.3 Backend modules

```mermaid
flowchart LR
  subgraph Domain
    auth[auth]
    identity[identity]
    reg[registration + admin]
    prot[protocolo]
    prop[propuesta]
    seg[seguimiento]
    canal[canal]
    notif[notification]
  end
  subgraph Shared
    events[events]
    sec[security]
    audit[audit]
    sched[scheduler]
    rt[realtime]
  end
  prot --> prop
  prot --> notif
  seg --> prot
  canal --> seg
  prot --> events
  notif --> events
  rt --> events
  prot --> audit
  sched --> notif
  auth --> sec
```

Selected edges only (derived from each `*.module.ts` import list, e.g. `apps/backend/src/domain/protocolo/protocolo.module.ts`);
`seg -> prot` and `canal -> seg` are **Inferred** from the data model (`Ejecucion.protocoloId`, `CanalItem.ejecucionId`)
and file layout, not verified in module imports.

### 4.4 Data model (core entities)

```mermaid
erDiagram
  USER ||--o| ACCOUNT : has
  USER ||--o| ALUMNO : is
  USER ||--o| PROFESOR : is
  USER ||--o| DIRECTOR_EXTERNO : is
  PROFESOR }o--o{ ACADEMIA : member
  PERIODO ||--o{ PROTOCOLO : in
  PROTOCOLO ||--o{ PROTOCOLO_MIEMBRO : students
  ALUMNO ||--o{ PROTOCOLO_MIEMBRO : joins
  PROTOCOLO ||--o{ PROTOCOLO_DIRECTOR : directed_by
  PROTOCOLO ||--o{ SINODAL_SLOT : reviewers
  SINODAL_SLOT ||--o{ SINODAL_EVALUACION : evaluated
  PROTOCOLO ||--o{ DICTAMEN : decided
  GRUPO ||--o{ EJECUCION : runs
  PROTOCOLO ||--o{ EJECUCION : stage
  EJECUCION ||--o{ INTENTO : grades
  EJECUCION ||--o{ CANAL_ITEM : channel
```

Source: `apps/backend/prisma/schema.prisma` (about 60 models, 22 migrations in `apps/backend/prisma/migrations/`).
Not drawn: messaging (`Conversation`, `Message`), notifications, push subscriptions, profile contact rows,
propuestas/consultas, canal tasks/grades/meetings, audit log, session and throttle tables.
Several invariants live in migrations, not in Prisma: partial unique indexes, CHECK constraints, an exclusion
constraint for non-overlapping periods (comments in `schema.prisma`).

Protocolo states: `DRAFT, FORMAT_CHECK, ACADEMY_APPROVED, SINODAL_SELECTION, IN_EVALUATION, AWAITING_DICTAMEN,
RESTRUCTURING, AWAITING_START, GROUP_ASSIGNED, TT_I, TT_II, TT_R, CLOSED, CANCELED` (`schema.prisma:99-118`);
the early part of the machine is documented in `docs/protocolo-design.md`.

### 4.5 Sequence: student submits a protocolo

```mermaid
sequenceDiagram
  participant U as Browser (protocolo.vue)
  participant N as Nuxt useApi
  participant G as Guards (Csrf, Auth)
  participant C as ProtocolosController
  participant S as ProtocoloService
  participant DB as PostgreSQL
  participant E as DomainEvents
  U->>N: submit()
  N->>G: POST /api/protocolos/:id/submit + CSRF header
  G->>DB: read account (status, role)
  G->>C: allowed (role ALUMNO)
  C->>S: submit(actorId, id)
  S->>DB: tx: lock row, check member, window, invites, formato, directores
  S->>DB: update state FORMAT_CHECK, event row, audit row
  S-->>E: queued event, emitted after commit
  C-->>U: 2xx
  E-->>U: websocket data.changed, notification.created
```

Sources: `apps/web/app/pages/protocolo.vue`, `apps/web/app/utils/api-client.ts`, `apps/backend/src/domain/auth/auth.guard.ts`,
`apps/backend/src/domain/protocolo/protocolo.service.ts:677`. The route is `POST /protocolos/:id/submit` (`protocolos.controller.ts:502`). Events are queued with `events.queue(tx, ...)` and emitted after commit
(`protocolo.service.ts:877-893`, `domain-events.ts`).

### 4.6 Sequence: login

```mermaid
sequenceDiagram
  participant U as Browser
  participant A as AuthController
  participant T as LoginThrottle
  participant AS as AuthService
  participant DB as PostgreSQL
  U->>A: POST /api/auth/login (username, password, altcha?)
  A->>T: check(username, ip)
  T->>DB: login_throttle rows
  A->>AS: authenticate(input, ip)
  AS->>DB: account + credential (argon2 verify)
  AS->>T: recordFailure or recordSuccess
  A->>DB: rotate session in session table
  A-->>U: user + fresh csrfToken, cookie __Host-catt.sid
```

Sources: `apps/backend/src/domain/auth/auth.controller.ts:74`, `apps/backend/src/domain/auth/auth.service.ts:40`,
`apps/backend/src/domain/auth/login-throttle.service.ts`. Captcha enforcement ordering inside `login` was not read in detail.

### 4.7 Sequence: browser push

```mermaid
sequenceDiagram
  participant S as Domain service
  participant E as DomainEvents
  participant N as NotificationService
  participant DB as PostgreSQL
  participant Q as pg-boss
  participant W as Worker (PushWorker)
  participant P as Push service
  S->>E: emit(event)
  E->>N: handle(event)
  N->>DB: insert notifications (rules from registry)
  N->>Q: send notification.push per subscription
  Q->>W: job
  W->>P: web-push (VAPID)
```

Sources: `apps/backend/src/domain/notification/notification.service.ts`, `push.service.ts`, `push.worker.ts`, `apps/backend/src/shared/event-bus/queues.ts`.
Push is skipped for a user with a focused tab: `PushService` calls `RealtimeGateway.isViewing` (`push.service.ts:109`).

### 4.8 Deployment

```mermaid
flowchart LR
  user[Browser] -->|:8080| proxy[caddy:2-alpine]
  proxy --> web[web :3000]
  proxy --> api[api :3000]
  web --> api
  api --> pg[(postgres:18)]
  api --> sw[(seaweedfs :8333)]
  worker[worker] --> pg
  migrate[migrate] --> pg
```

`docker-compose.yml` is for local/demo use; there is no automated deploy (`docs/deployment.md`). Exactly one `api` replica is
supported; the `worker` may scale (`docs/deployment.md`).

## 5. Component catalog

| Component                  | Responsibility                                | Tech                              | Key files                                          | Depends on              | Used by         |
| -------------------------- | --------------------------------------------- | --------------------------------- | -------------------------------------------------- | ----------------------- | --------------- |
| `apps/web`                 | SSR UI for all roles                          | Nuxt 4, Vue 3.5, Tailwind 4, i18n | `app/pages/`, `app/composables/`, `nuxt.config.ts` | contracts, API          | browsers        |
| `apps/backend` (api)       | REST API, websocket, scanners                 | NestJS 12, Prisma 7, Zod          | `src/main.ts`, `src/app.module.ts`                 | Postgres, S3, contracts | web             |
| `apps/backend` (worker)    | Sends Web Push jobs                           | NestJS context, pg-boss           | `src/worker.ts`, `src/worker.module.ts`            | Postgres                | api (via queue) |
| `apps/backend` (CLI, seed) | Admin CLI and dev seed                        | Nest standalone                   | `src/cli.ts`, `src/seed.ts`                        | Postgres                | operators       |
| `packages/contracts`       | Zod schemas and constants shared by both apps | Zod 4, tsc                        | `src/index.ts`                                     | none                    | web, backend    |
| `packages/config`          | Shared tsconfig and ESLint presets            |                                   | `eslint/node.mjs`, `eslint/vue.mjs`                |                         | all workspaces  |
| `infra/caddy`              | Single-origin reverse proxy                   | Caddy                             | `Caddyfile`                                        |                         | compose         |

Backend domain modules (`apps/backend/src/domain/`):

| Module                  | Responsibility                                                         | Key files                                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth`                  | Login, logout, sessions, throttling, captcha, change password/username | `auth.service.ts`, `auth.guard.ts`, `login-throttle.service.ts`, `altcha.service.ts`                                                              |
| `identity`              | Users, accounts, invitations, passwords                                | `identity.service.ts`, `invitation.service.ts`, `password.service.ts`                                                                             |
| `registration`, `admin` | Student registration, staff review of accounts, professor admin        | `registration.controller.ts`, `admin/registrations.controller.ts`                                                                                 |
| `academia`              | Departments, membership, jefe                                          | `academia.service.ts`                                                                                                                             |
| `calendar`              | Periods, events (registration window, holidays)                        | `calendar.service.ts`                                                                                                                             |
| `profile`               | Contact data and visibility between users                              | `profile.service.ts`                                                                                                                              |
| `archivo`               | Upload (magic-byte checks), authorized download                        | `archivo.service.ts`, `archivos.controller.ts`                                                                                                    |
| `propuesta`             | Professor proposals and student inquiries                              | `propuesta.service.ts`                                                                                                                            |
| `protocolo`             | Draft, directores, format check, sinodales, evaluation, dictamen       | `protocolo.service.ts`, `protocolo.review.service.ts`, `protocolo.sinodal.service.ts`, `protocolo.evaluacion.service.ts`, `protocolo.scanners.ts` |
| `seguimiento`           | Groups, placement, executions, final grade                             | `grupo.service.ts`, `ejecucion.service.ts`, `resultado.service.ts`                                                                                |
| `canal`                 | Per-execution channel: announcements, assignments, meetings, grading   | `canal.service.ts`, `canal.access.ts`, `canal.scanners.ts`                                                                                        |
| `messaging`             | Conversations and messages                                             | `messaging.service.ts`                                                                                                                            |
| `notification`          | Rule registry, inbox, push subscriptions, push worker                  | `notification.service.ts`, `notification.registry.ts`, `push.worker.ts`                                                                           |

Shared modules (`apps/backend/src/shared/`): `audit` (hash-chained log), `clock`, `event-bus` (pg-boss), `events`,
`health`, `http` (filter, request id), `logging` (pino), `realtime` (ws), `scheduler`, `security` (session, CSRF, decorators),
`storage` (S3), `docs` (Swagger from Zod).

## 6. Architecture explanation

**Request flow.** Browser -> Caddy -> Nuxt (pages) or API (`/api`). Pipeline in the API (`apps/backend/src/app.setup.ts`): request id, helmet,
cookie parser, express-session on Postgres, then global guards `CsrfGuard` (unsafe methods) and `AuthGuard` (default deny, re-reads the
account on every request so disabling takes effect immediately), controller, service, Prisma. All errors pass through
`AllExceptionsFilter`. On the server, Nuxt forwards the visitor's cookie to the API and relays `Set-Cookie` back (`useApi.ts`).

**Module boundaries.** Enforced by lint, not just convention (`packages/config/eslint/node.mjs`). Cross-domain calls go through exported services
(for example `ProtocoloService` uses `CalendarService`, `PropuestaService`, `ArchivoService`). Reverse dependencies are avoided with registries:
`ArchivoService.registerUsage` and `ProfileService.registerRelation` let a domain say who may read a file or profile without the core importing it
(`protocolo.service.ts:131-150`). Same for `NotificationRegistry` and `SchedulerService`.

**State and data.** Backend is stateless except the websocket registry and scanner execution, both in the API process (hence the single-replica
limit). Authoritative state is Postgres. Business invariants are a mix of service checks and database constraints; state transitions write a
`protocolo_eventos` row and an `audit_log` row. Frontend state is server-rendered `useAsyncData` results, `useState` for session/CSRF/clock, and
websocket-triggered reloads.

**Authentication and authorization.** Username/password (argon2) with `HttpOnly`, `SameSite=Strict` cookies, `__Host-` prefix when secure;
idle 30 min / absolute 8 h, or 7 d / 30 d with "remember" (`shared/security/session.runtime.ts`). CSRF is double-submit (`csrf-csrf`) bound to
the session. Login uses per-username and per-IP throttling with lockout plus an Altcha proof-of-work captcha (`login-throttle.service.ts`,
`domain/auth/altcha.service.ts`). Accounts have states (`PENDING_REVIEW`, `ACTIVE`, `DENIED`, `DISABLED`); non-active or must-change-password accounts reach only
`@AllowRestricted()` routes. Roles are the immutable user type; object-level rules are in services (a non-member gets "not found").
The websocket reuses the session cookie, checks same origin and re-validates accounts each minute (`realtime.gateway.ts`).

**Time-based work.** Domains register scanners (cron, institution time zone); pg-boss stores the schedule and the worker enqueues it, but scanners
execute in the API (`scheduler.service.ts`). Scanners are idempotent and emit events with dedupe keys.

**Build and deploy.** CI (`.github/workflows/ci.yml`): `check` (format, lint, typecheck, unit), `e2e` (Postgres 18 + SeaweedFS, schema/migration drift
check), `docker` (build matrix `api`, `worker`, `web`, `migrate`, no push). The multi-stage `Dockerfile` prunes the backend with `pnpm deploy`.
No CD stage exists; deployment is manual (`docs/deployment.md`, currently untracked in git).

## 7. Pros and cons

| Aspect          | Strengths                                                                                                                                                   | Weaknesses                                                                                                                                                                                                                                    |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Maintainability | Lint-enforced module boundaries (`packages/config/eslint/node.mjs`); uniform controller/service/errors shape; design docs per phase (`docs/*-design.md`)    | Large services (`protocolo.service.ts` 1,188 lines; domain code totals ~13k lines); design docs are partly stale (e.g. `docs/protocolo-design.md` says "no code written")                                                                     |
| Scalability     | Stateless HTTP; worker scalable; jobs in Postgres                                                                                                           | Single `api` replica only: websocket registry and scanners are process-local (`docs/deployment.md`, `realtime.gateway.ts`); Postgres carries data, sessions and queue                                                                         |
| Security        | Default-deny auth, CSRF, strict cookies, helmet, Altcha, lockout, magic-byte upload checks, hash-chained audit log, env validated at boot (`env.schema.ts`) | Login is the only rate-limited endpoint (no general throttler found); dev fallback secrets exist outside production (`session.runtime.ts:9`, `csrf.provider.ts`); compose ships dev credentials                                               |
| Testability     | 21 e2e specs on real Postgres/S3 (`apps/backend/test/`); injectable clock; pure helpers unit-tested                                                         | Web has 2 spec files; no component, page or contract tests; e2e requires Docker services                                                                                                                                                      |
| Coupling        | Registries and events invert dependencies; contracts give end-to-end types                                                                                  | Domain services reach into many modules (e.g. `ProtocoloService` constructor has 8 dependencies); contracts must be built before anything compiles (CI orders this explicitly)                                                                |
| Reliability     | Events emitted after commit; scanners idempotent; pg-boss retries and dead-letter for push                                                                  | `DomainEvents` is in-memory: a crash between commit and emit loses `data.changed` and notification creation (**Inferred** from `domain-events.ts`; no outbox)                                                                                 |
| Technical debt  | Clear migration history (22 migrations)                                                                                                                     | `socket.io-client` in `apps/web/package.json` and `SocketIOAttachment` in `schema.prisma:29` have no usages (transport is `ws`); Pinia registered but unused; `session.runtime.ts` comment says "shared by replicas" while websockets are not |

## 8. Risks and recommendations

| Priority | Item                                                                                                                                                 | Rationale                                                                                         |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| High     | Add a transactional outbox (or at least persist notifications inside the originating transaction)                                                    | In-memory events can be lost on crash or deploy; users miss notifications and live refresh        |
| High     | Remove dev-secret fallbacks when `NODE_ENV` is unset or when running behind a public host; make compose secrets non-default in a deploy template     | Predictable session and CSRF secrets if the env is misconfigured                                  |
| High     | Add a general rate limiter (per IP/user) for write and search endpoints                                                                              | Only login is throttled; uploads (10 MiB) and search endpoints are exposed to authenticated abuse |
| Medium   | Decide the multi-instance story: move websocket presence and scanner execution to Postgres (LISTEN/NOTIFY, queue) or document the limit as permanent | Blocks horizontal scaling and zero-downtime deploys                                               |
| Medium   | Add web tests (page-level with Vitest + Vue Test Utils, a few Playwright flows for alumno and personal)                                              | Large pages (e.g. `pages/protocolo.vue`) are untested                                             |
| Medium   | Add a CD job or a documented release procedure; track `docs/deployment.md`                                                                           | Pipeline stops at "docker build"                                                                  |
| Medium   | Split `ProtocoloService` and extract view-model builders                                                                                             | Size and the 8-dependency constructor                                                             |
| Low      | Delete `socket.io-client`, `SocketIOAttachment` and the unused Pinia module (or add stores)                                                          | Dead weight                                                                                       |
| Low      | Update design docs to "as built" and archive proposals                                                                                               | Stale status lines mislead new contributors                                                       |
| Low      | Consider a second locale or remove i18n indirection if Spanish stays the only language                                                               | Cost without benefit today                                                                        |

## 9. Open questions

1. Is a university integration (SSO, official student roster, email) planned? None exists in code; accounts are self-registered and staff-reviewed.
2. Where is production hosted, and who runs it? The repo ships only a dev/demo Compose file and no CD.
3. Is the single-API-instance constraint acceptable for expected load (concurrent students at registration windows)?
4. Which design docs are authoritative? `docs/project_model_reference.md` uses the old P-1/P-2/P-R naming, the code uses TT-I/TT-II/TT-R.
5. Are `socket.io-client`, the `SocketIOAttachment` table and Pinia leftovers or planned? (Treated as unused here.)
6. `.github/workflows/ci.yml` has uncommitted changes and `docs/deployment.md` is untracked; this document describes the working tree.
7. Was the "milestones/deliverables" flow in the brief intended? The code models weekly channel tasks (`CanalTarea`, `CanalEntrega`) rather than generic milestones.
