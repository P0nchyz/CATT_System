import { NestFactory } from "@nestjs/core";
import { Logger as NestLogger } from "@nestjs/common";
import { WorkerModule } from "./worker.module.js";
import { Logger } from "./shared/logging/index.js";

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  // SIGTERM/SIGINT -> onModuleDestroy -> boss.stop({ graceful: true })
  app.enableShutdownHooks();
  new NestLogger("Worker").log("Worker started");
}

bootstrap().catch((err) => {
  console.error(err);
  process.exit(1);
});
