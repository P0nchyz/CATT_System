import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import type { PushPayload } from "@CATT_System/contracts";
import { PrismaService } from "../../prisma/prisma.service.js";
import { BossService } from "../../shared/event-bus/index.js";
import { PushGoneError, PushSender } from "./push.sender.js";

/** Runs in the worker process: sends the queued pushes. */
@Injectable()
export class PushWorker implements OnModuleInit {
  private readonly logger = new Logger(PushWorker.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: PushSender,
    private readonly boss: BossService,
  ) {}

  async onModuleInit() {
    if (!this.sender.enabled) {
      this.logger.warn("VAPID keys are not set: browser push is off, queued jobs wait");
      return;
    }
    await this.boss.work("notification.push", async (jobs) => {
      for (const job of jobs) await this.deliver(job.data.subscriptionId, job.data.notificationId);
    });
  }

  /** Throws on a temporary failure so the queue retries; a vanished subscription is just deleted. */
  async deliver(subscriptionId: string, notificationId: string) {
    const [subscription, notification] = await Promise.all([
      this.prisma.pushSubscription.findUnique({ where: { id: subscriptionId } }),
      this.prisma.notification.findUnique({ where: { id: notificationId } }),
    ]);
    // Gone, or already read (the person came back to the site meanwhile): nothing to show.
    if (!subscription || !notification || notification.readAt) return;
    if (notification.userId !== subscription.userId) return;
    const payload: PushPayload = {
      id: notification.id,
      title: notification.title,
      body: notification.body,
      url: notification.url,
    };
    try {
      await this.sender.send(subscription, JSON.stringify(payload));
      await this.prisma.pushSubscription.update({
        where: { id: subscription.id },
        data: { lastSuccessAt: new Date(), failures: 0 },
      });
    } catch (error) {
      if (error instanceof PushGoneError) {
        await this.prisma.pushSubscription.deleteMany({ where: { id: subscription.id } });
        return;
      }
      await this.prisma.pushSubscription.updateMany({
        where: { id: subscription.id },
        data: { failures: { increment: 1 } },
      });
      throw error;
    }
  }
}
