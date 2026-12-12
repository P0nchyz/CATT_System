# @CATT_System/backend

NestJS API plus a pg-boss worker and an admin CLI. Run everything from the repo root.

```bash
pnpm infra:up       # Postgres + SeaweedFS (once per session)
pnpm db:migrate     # apply migrations, regenerate the Prisma client
pnpm dev            # contracts (watch) + API + web
```

| Process | Command                                       | Port                          |
| ------- | --------------------------------------------- | ----------------------------- |
| API     | `pnpm dev:api`                                | 3000 (`PORT`)                 |
| Web     | `pnpm dev:web`                                | 3001 (proxies `/api` to 3000) |
| Worker  | `pnpm dev:worker`                             | none                          |
| CLI     | `pnpm --filter @CATT_System/backend cli help` | none                          |
| Seed    | `pnpm db:seed`                                | none (sample data, dev only)  |

The seed creates sample accounts (one password for all, printed at the end), academias, a protocolo draft and
periods through the domain services. It refuses to run twice and with `NODE_ENV=production`
(set `ALLOW_SEED=true` to run it against the local compose stack).

Full stack in containers (`docker compose up --build`) is served at http://localhost:8080.

## Tests

```bash
pnpm test                                        # unit tests, no infrastructure
pnpm infra:test:up                               # throwaway Postgres (5433) + SeaweedFS (8334)
pnpm --filter @CATT_System/backend test:e2e      # integration tests
```
