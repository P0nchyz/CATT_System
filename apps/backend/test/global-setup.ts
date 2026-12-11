import { execSync } from "node:child_process";
import { existsSync } from "node:fs";

/** Brings the throwaway test DB (docker compose --profile test) up to the current schema. */
export default function setup() {
  const env = process.env;
  // Until the first migration exists, push the schema directly.
  const cmd = existsSync("prisma/migrations")
    ? "pnpm exec prisma migrate deploy"
    : "pnpm exec prisma db push --accept-data-loss";
  execSync(cmd, { env, stdio: "inherit" });
}
