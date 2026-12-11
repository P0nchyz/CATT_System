import { Module } from "@nestjs/common";
import { SendEmailHandler } from "./send-email.handler.js";

@Module({
  providers: [SendEmailHandler],
  exports: [SendEmailHandler],
})
export class NotificationModule {}
