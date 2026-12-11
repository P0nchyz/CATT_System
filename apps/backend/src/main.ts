import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { AppModule } from "./app.module.js";
import { configureApp } from "./app.setup.js";
import type { EnvConfig } from "./config/env.schema.js";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  configureApp(app);
  const config = app.get<ConfigService<EnvConfig, true>>(ConfigService);
  await app.listen(config.get("PORT"));
}
void bootstrap();
