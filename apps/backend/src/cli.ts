import { userInfo } from "node:os";
import { NestFactory } from "@nestjs/core";
import { EXIT_OK, EXIT_USAGE, runCli, USAGE } from "./cli.commands.js";
import { CliModule } from "./cli.module.js";
import { IdentityService } from "./domain/identity/index.js";
import { createPrompter } from "./shared/cli/index.js";

async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === "--") argv.shift(); // pnpm forwards a literal "--"
  // Help needs no database.
  if (argv.length === 0 || ["help", "--help", "-h"].includes(argv[0]!)) {
    console.log(USAGE);
    return argv.length === 0 ? EXIT_USAGE : EXIT_OK;
  }

  const app = await NestFactory.createApplicationContext(CliModule, { logger: ["error"] });
  const prompt = createPrompter({ input: process.stdin, output: process.stderr });
  try {
    return await runCli(argv, {
      identity: app.get(IdentityService),
      prompt,
      actor: `cli:${userInfo().username}`,
      out: (l) => console.log(l),
      err: (l) => console.error(l),
    });
  } finally {
    prompt.close();
    await app.close();
  }
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
