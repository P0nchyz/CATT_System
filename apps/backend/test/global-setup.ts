import { execSync } from "node:child_process";

/** Brings the throwaway test DB (docker compose --profile test) up to the current schema. */
export default function setup() {
  execSync("pnpm exec prisma migrate deploy", { env: process.env, stdio: "inherit" });
}
