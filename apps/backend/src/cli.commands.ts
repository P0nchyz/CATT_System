import { parseArgs } from "node:util";
import type { IdentityService } from "./domain/identity/index.js";
import type { Prompter } from "./shared/cli/index.js";

export const EXIT_OK = 0;
export const EXIT_ERROR = 1;
export const EXIT_USAGE = 2;

export const USAGE = `Uso: catt-cli <comando> [opciones]

Cuentas personal_CATT (administradores):
  create [--username U] [--name N] [--last-name L] [--second-last-name S]
                              Crea una cuenta; lo que falte se pregunta. La contraseña se
                              escribe sin eco (o por stdin si no hay terminal).
  list                        Lista las cuentas personal_CATT
  disable <usuario> [--force] Desactiva la cuenta y cierra sus sesiones. Sin --force no
                              permite desactivar a la última cuenta activa.
  enable <usuario>            Reactiva la cuenta
  reset-password <usuario>    Define una nueva contraseña, cierra sesiones y quita el bloqueo
  unlock <usuario>            Quita el bloqueo por intentos fallidos
`;

export interface CliContext {
  identity: IdentityService;
  prompt: Prompter;
  /** Audit actor, e.g. `cli:<os user>`. */
  actor: string;
  out: (line: string) => void;
  err: (line: string) => void;
}

/** Runs one command and returns the process exit code. Never throws. */
export async function runCli(argv: string[], ctx: CliContext): Promise<number> {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case "create":
        return await create(rest, ctx);
      case "list":
        return await list(ctx);
      case "disable":
        return await disable(rest, ctx);
      case "enable":
        return await simple(rest, ctx, "enable", "habilitada", (u) =>
          ctx.identity.enable(ctx.actor, u),
        );
      case "reset-password":
        return await resetPassword(rest, ctx);
      case "unlock":
        return await simple(rest, ctx, "unlock", "desbloqueada", (u) =>
          ctx.identity.unlock(ctx.actor, u),
        );
      case undefined:
      case "help":
      case "--help":
      case "-h":
        ctx.out(USAGE);
        return command === undefined ? EXIT_USAGE : EXIT_OK;
      default:
        ctx.err(`Comando desconocido: ${command}\n\n${USAGE}`);
        return EXIT_USAGE;
    }
  } catch (error) {
    if (error instanceof UsageError) {
      ctx.err(error.message);
      return EXIT_USAGE;
    }
    ctx.err(`Error: ${error instanceof Error ? error.message : String(error)}`);
    return EXIT_ERROR;
  }
}

class UsageError extends Error {}

function parse<T extends Parameters<typeof parseArgs>[0]>(args: string[], options: T) {
  try {
    return parseArgs({ args, allowPositionals: true, ...options });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}

function usernameArg(positionals: string[], command: string) {
  const [username, extra] = positionals;
  if (!username || extra) throw new UsageError(`Uso: catt-cli ${command} <usuario>`);
  return username;
}

async function create(args: string[], ctx: CliContext) {
  const { values } = parse(args, {
    options: {
      username: { type: "string" },
      name: { type: "string" },
      "last-name": { type: "string" },
      "second-last-name": { type: "string" },
    },
  });
  const username = values.username ?? (await ctx.prompt.ask("Usuario: "));
  const name = values.name ?? (await ctx.prompt.ask("Nombre(s): "));
  const lastName = values["last-name"] ?? (await ctx.prompt.ask("Apellido paterno: "));
  const secondLastName =
    values["second-last-name"] ??
    ((await ctx.prompt.ask("Apellido materno (opcional): ")) || undefined);
  const password = await ctx.prompt.askSecret("Contraseña: ");

  const user = await ctx.identity.createPersonalCatt(ctx.actor, {
    username,
    name,
    lastName,
    secondLastName,
    password,
  });
  ctx.out(`Cuenta personal_CATT creada: ${user.account?.username} (${user.id})`);
  return EXIT_OK;
}

async function list(ctx: CliContext) {
  const accounts = await ctx.identity.listPersonalCatt();
  if (accounts.length === 0) {
    ctx.out("No hay cuentas personal_CATT. Crea la primera con: catt-cli create");
    return EXIT_OK;
  }
  for (const a of accounts) {
    const fullName = [a.user.name, a.user.lastName, a.user.secondLastName]
      .filter(Boolean)
      .join(" ");
    ctx.out(`${a.username.padEnd(24)} ${a.status.padEnd(9)} ${fullName}`);
  }
  return EXIT_OK;
}

async function disable(args: string[], ctx: CliContext) {
  const { positionals, values } = parse(args, { options: { force: { type: "boolean" } } });
  const username = usernameArg(positionals, "disable [--force]");
  const account = await ctx.identity.findPersonalCattByUsername(username);
  if (!values.force && account.status === "ACTIVE") {
    if ((await ctx.identity.countActivePersonalCatt()) <= 1) {
      throw new Error("Es la última cuenta personal_CATT activa; usa --force si es intencional");
    }
  }
  await ctx.identity.disable(ctx.actor, account.userId);
  ctx.out(`Cuenta ${account.username} deshabilitada; sus sesiones fueron cerradas`);
  return EXIT_OK;
}

async function resetPassword(args: string[], ctx: CliContext) {
  const { positionals } = parse(args, { options: {} });
  const username = usernameArg(positionals, "reset-password");
  const account = await ctx.identity.findPersonalCattByUsername(username);
  const password = await ctx.prompt.askSecret("Nueva contraseña: ");
  await ctx.identity.resetPersonalCattPassword(ctx.actor, account.userId, password);
  ctx.out(`Contraseña de ${account.username} actualizada; sus sesiones fueron cerradas`);
  return EXIT_OK;
}

/** enable / unlock: look the account up by username and apply one service call. */
async function simple(
  args: string[],
  ctx: CliContext,
  command: string,
  past: string,
  apply: (userId: string) => Promise<unknown>,
) {
  const { positionals } = parse(args, { options: {} });
  const username = usernameArg(positionals, command);
  const account = await ctx.identity.findPersonalCattByUsername(username);
  await apply(account.userId);
  ctx.out(`Cuenta ${account.username} ${past}`);
  return EXIT_OK;
}
