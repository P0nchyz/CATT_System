import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { AuditModule } from "../../shared/audit/index.js";
import { SecurityModule } from "../../shared/security/index.js";
import { IdentityModule } from "../identity/index.js";
import { AltchaService } from "./altcha.service.js";
import { AuthController } from "./auth.controller.js";
import { AuthGuard } from "./auth.guard.js";
import { AuthService } from "./auth.service.js";
import { LoginThrottleService } from "./login-throttle.service.js";
import { SessionService } from "./session.service.js";

@Module({
  imports: [IdentityModule, AuditModule, SecurityModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    AltchaService,
    LoginThrottleService,
    SessionService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [SessionService, AltchaService],
})
export class AuthModule {}
