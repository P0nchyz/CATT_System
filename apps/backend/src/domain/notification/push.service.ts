import { Injectable, Logger, Optional } from "@nestjs/common";
import type { PushKey, PushSubscriptionRequest } from "@CATT_System/contracts";
import { PrismaService } from "../../prisma/prisma.service.js";
import { BossService } from "../../shared/event-bus/index.js";
import { ApiHttpException } from "../../shared/http/index.js";
import { RealtimeGateway } from "../../shared/realtime/index.js";
import { PushSender } from "./push.sender.js";

/**
 * Push services of the browsers we support. A subscription endpoint comes from the client and the
 * server will POST to it, so only these hosts are accepted (never an internal address).
 */
const PUSH_HOSTS = [
  "fcm.googleapis.com", // Chrome, Edge, Brave, Opera
  ".push.services.mozilla.com", // Firefox
  ".push.apple.com", // Safari
  ".notify.windows.com", // legacy Edge
];
const MAX_PER_USER = 10;

export const allowedEndpoint = (endpoint: string) => {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return false;
    const host = url.hostname;
    return PUSH_HOSTS.some((h) => (h.startsWith(".") ? host.endsWith(h) : host === h));
  } catch {
    return false;
  }
};

/**
 * Browser push, the third channel of a notification (after the inbox row and the websocket): it is
 * queued only for people with no open tab, one job per browser. Best effort; the inbox is the truth.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: PushSender,
    @Optional() private readonly boss?: BossService,
    @Optional() private readonly realtime?: RealtimeGateway,
  ) {}

  key(): PushKey {
    if (!this.sender.publicKey) {
      throw new ApiHttpException(
        404,
        "not_found",
        "Las notificaciones del navegador no están activas",
      );
    }
    return { publicKey: this.sender.publicKey };
  }

  /** One browser, one row: subscribing again (or from another login) updates it. */
  async subscribe(userId: string, input: PushSubscriptionRequest, userAgent: string | undefined) {
    this.key();
    if (!allowedEndpoint(input.endpoint)) {
      throw new ApiHttpException(400, "bad_request", "El servicio de notificaciones no es válido");
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.pushSubscription.upsert({
        where: { endpoint: input.endpoint },
        create: {
          userId,
          endpoint: input.endpoint,
          p256dh: input.keys.p256dh,
          auth: input.keys.auth,
          userAgent: userAgent?.slice(0, 300) ?? null,
        },
        update: {
          userId,
          p256dh: input.keys.p256dh,
          auth: input.keys.auth,
          userAgent: userAgent?.slice(0, 300) ?? null,
          failures: 0,
        },
      });
      // Keep only the newest browsers of a person.
      const old = await tx.pushSubscription.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        skip: MAX_PER_USER,
        select: { id: true },
      });
      await tx.pushSubscription.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
    });
  }

  async unsubscribe(userId: string, endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
  }

  /** Does this person have a browser registered? (for the settings switch) */
  async mine(userId: string) {
    const rows = await this.prisma.pushSubscription.findMany({
      where: { userId },
      select: { endpoint: true },
    });
    return { endpoints: rows.map((r) => r.endpoint) };
  }

  /** Called after a notification was stored: queues a push per browser if nobody has a tab open. */
  async announce(userId: string, notificationId: string) {
    if (!this.sender.enabled || !this.boss) return;
    if (this.realtime?.isViewing(userId)) return;
    const subscriptions = await this.prisma.pushSubscription.findMany({
      where: { userId },
      select: { id: true },
    });
    for (const s of subscriptions) {
      try {
        await this.boss.send("notification.push", { subscriptionId: s.id, notificationId });
      } catch (error) {
        this.logger.error(`Could not queue a push for ${userId}`, error);
      }
    }
  }
}
