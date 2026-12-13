import { Module } from "@nestjs/common";
import { EventsModule } from "../../shared/events/index.js";
import { SchedulerModule } from "../../shared/scheduler/index.js";
import { NotificationController } from "./notification.controller.js";
import { NotificationRegistry } from "./notification.registry.js";
import { NotificationService } from "./notification.service.js";
import { PushController } from "./push.controller.js";
import { PushSender } from "./push.sender.js";
import { PushService } from "./push.service.js";
import { PushWorker } from "./push.worker.js";

/** The core of notifications. Imports no other domain: domains register rules in their own code. */
@Module({
  imports: [EventsModule, SchedulerModule],
  controllers: [NotificationController, PushController],
  providers: [NotificationService, NotificationRegistry, PushService, PushSender],
  exports: [NotificationService, NotificationRegistry],
})
export class NotificationModule {}

/** Sends the queued pushes. Only the worker process imports this. */
@Module({
  providers: [PushSender, PushWorker],
})
export class PushWorkerModule {}
