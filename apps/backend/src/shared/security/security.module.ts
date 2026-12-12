import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { CsrfController } from "./csrf.controller.js";
import { CsrfGuard } from "./csrf.guard.js";
import { csrfProvider } from "./csrf.provider.js";
import { SessionRuntime } from "./session.runtime.js";

@Module({
  exports: [SessionRuntime, csrfProvider],
  controllers: [CsrfController],
  providers: [SessionRuntime, csrfProvider, { provide: APP_GUARD, useClass: CsrfGuard }],
})
export class SecurityModule {}
