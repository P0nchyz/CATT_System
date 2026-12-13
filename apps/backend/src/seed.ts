import { NestFactory } from "@nestjs/core";
import { AcademiaService } from "./domain/academia/index.js";
import { CalendarService } from "./domain/calendar/index.js";
import { IdentityService, InvitationService } from "./domain/identity/index.js";
import { MessagingService } from "./domain/messaging/index.js";
import { PropuestaService } from "./domain/propuesta/index.js";
import { DomainEvents } from "./shared/events/index.js";
import { ProtocoloService } from "./domain/protocolo/index.js";
import { runSeed } from "./seed.run.js";
import { SeedModule } from "./seed.module.js";

/**
 * `pnpm db:seed`: sample users, academias and periods for development and demos.
 * Known passwords: refuses to run with NODE_ENV=production unless ALLOW_SEED=true (the local
 * docker compose stack runs the production build).
 */
async function main() {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_SEED !== "true") {
    console.error("El seed crea cuentas con contraseña conocida; no se ejecuta en producción.");
    console.error("En un entorno local con el build de producción, usa ALLOW_SEED=true.");
    return 1;
  }

  const app = await NestFactory.createApplicationContext(SeedModule, { logger: ["error"] });
  try {
    await runSeed({
      identity: app.get(IdentityService),
      invitations: app.get(InvitationService),
      academias: app.get(AcademiaService),
      calendar: app.get(CalendarService),
      protocolos: app.get(ProtocoloService),
      propuestas: app.get(PropuestaService),
      messaging: app.get(MessagingService),
      out: (line) => console.log(line),
    });
    // Notifications are written by event handlers: let them finish before closing.
    await app.get(DomainEvents).idle();
    return 0;
  } finally {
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
