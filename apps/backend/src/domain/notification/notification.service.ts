import { Injectable, Logger } from "@nestjs/common";
import {
  NOTIFICATIONS_PAGE_SIZE,
  type Notification as NotificationDto,
  type NotificationPage,
  type UnreadCount,
} from "@CATT_System/contracts";
import { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { DomainEvents, type DomainEvent } from "../../shared/events/index.js";
import { ApiHttpException } from "../../shared/http/index.js";
import { SchedulerService } from "../../shared/scheduler/index.js";
import {
  NotificationRegistry,
  type NotificationRule,
  type NotificationText,
} from "./notification.registry.js";
import { PushService } from "./push.service.js";

type Row = Prisma.NotificationGetPayload<object>;

const toDto = (n: Row): NotificationDto => ({
  id: n.id,
  type: n.type,
  category: n.category,
  title: n.title,
  body: n.body,
  url: n.url,
  count: n.count,
  createdAt: n.createdAt.toISOString(),
  read: n.readAt !== null,
});

const READ_RETENTION_DAYS = 90;

const isDuplicate = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/**
 * Turns domain events into notifications: finds the rules registered for the event, resolves who is
 * told (active accounts only, never the actor), stores one row per person and tells their open tabs.
 * The stored row is the source of truth; every channel (websocket now, browser push later) only
 * announces it. A failing rule is logged by `DomainEvents` and never affects the emitter.
 */
@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: NotificationRegistry,
    private readonly events: DomainEvents,
    private readonly push: PushService,
    scheduler: SchedulerService,
  ) {
    events.on((event) => this.handle(event));
    scheduler.register({
      name: "notifications.retention",
      cron: "30 3 * * *",
      run: async () => void (await this.deleteOldRead()),
    });
  }

  // ---------------------------------------------------- creating

  private async handle(event: DomainEvent) {
    for (const rule of this.registry.rulesFor(event.type)) await this.apply(rule, event);
  }

  private async apply(rule: NotificationRule, event: DomainEvent) {
    const wanted = [...new Set(await (rule.recipients?.(event) ?? event.recipients))].filter(
      (id) => id !== event.actorId,
    );
    if (wanted.length === 0) return;
    const active = await this.prisma.account.findMany({
      where: {
        userId: { in: wanted },
        status: "ACTIVE",
        deletedAt: null,
        user: { deletedAt: null },
      },
      select: { userId: true, user: { select: { type: true } } },
    });
    if (active.length === 0) return;

    const groupKey = rule.group?.(event);
    const dedupeKey = rule.dedupe?.(event);
    for (const { userId, user } of active) {
      try {
        const text = await rule.render(event, { userId, type: user.type });
        const row = await this.store(userId, rule, text, groupKey, dedupeKey);
        if (row) {
          this.events.emit({
            type: "notification.created",
            recipients: [userId],
            data: { notification: toDto(row) },
          });
          // Browser push for people with no tab open (queued; never blocks or fails the rest).
          await this.push.announce(userId, row.id);
        }
      } catch (error) {
        // One person failing must not stop the others.
        this.logger.error(`Notification ${rule.event} for ${userId} failed`, error);
      }
    }
  }

  /** The row created or updated; null when it was a repeat (dedupe key). */
  private async store(
    userId: string,
    rule: NotificationRule,
    text: NotificationText,
    groupKey: string | undefined,
    dedupeKey: string | undefined,
  ): Promise<Row | null> {
    const content = {
      title: text.title,
      body: text.body,
      url: text.url,
      data: (text.data ?? {}) as Prisma.InputJsonValue,
    };
    // Two tries: if another event creates the group's row between our update and our create,
    // the unique index rejects the create and the second pass updates that row.
    for (let attempt = 0; attempt < 2; attempt++) {
      if (groupKey) {
        const [updated] = await this.prisma.notification.updateManyAndReturn({
          where: { userId, groupKey, readAt: null },
          data: { ...content, count: { increment: 1 }, createdAt: new Date() },
        });
        if (updated) return updated;
      }
      try {
        return await this.prisma.notification.create({
          data: {
            userId,
            type: rule.event,
            category: rule.category,
            ...content,
            groupKey: groupKey ?? null,
            dedupeKey: dedupeKey ?? null,
          },
        });
      } catch (error) {
        if (!isDuplicate(error)) throw error;
        if (dedupeKey) return null;
      }
    }
    return null;
  }

  // ---------------------------------------------------- reading (the logged-in user's own)

  /** Newest first (most recently updated first). `before` is the last id of the previous page. */
  async list(
    userId: string,
    query: { before?: string; unread?: boolean },
  ): Promise<NotificationPage> {
    let after: Prisma.NotificationWhereInput = {};
    if (query.before) {
      const cursor = await this.prisma.notification.findFirst({
        where: { id: query.before, userId },
      });
      if (!cursor) throw new ApiHttpException(404, "not_found", "La notificación no existe");
      after = {
        OR: [
          { createdAt: { lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, id: { lt: cursor.id } },
        ],
      };
    }
    const rows = await this.prisma.notification.findMany({
      where: { userId, ...(query.unread && { readAt: null }), ...after },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: NOTIFICATIONS_PAGE_SIZE + 1,
    });
    return {
      items: rows.slice(0, NOTIFICATIONS_PAGE_SIZE).map(toDto),
      hasMore: rows.length > NOTIFICATIONS_PAGE_SIZE,
    };
  }

  async unreadCount(userId: string): Promise<UnreadCount> {
    return { count: await this.prisma.notification.count({ where: { userId, readAt: null } }) };
  }

  // ---------------------------------------------------- retention

  /** Read notifications go after 90 days; unread ones stay until they are read. */
  async deleteOldRead(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - READ_RETENTION_DAYS * 86_400_000);
    const { count } = await this.prisma.notification.deleteMany({
      where: { readAt: { lt: cutoff } },
    });
    return count;
  }

  // ---------------------------------------------------- marking read

  async markRead(userId: string, id: string): Promise<UnreadCount> {
    const own = await this.prisma.notification.findFirst({ where: { id, userId } });
    if (!own) throw new ApiHttpException(404, "not_found", "La notificación no existe");
    await this.read(userId, { id });
    return this.unreadCount(userId);
  }

  async markAllRead(userId: string): Promise<UnreadCount> {
    await this.read(userId, {});
    return { count: 0 };
  }

  /** Called by a domain when the person has seen what the group stands for (a conversation). */
  async markGroupRead(userId: string, groupKey: string) {
    await this.read(userId, { groupKey });
  }

  private async read(userId: string, where: { id?: string; groupKey?: string }) {
    const updated = await this.prisma.notification.updateManyAndReturn({
      where: { userId, readAt: null, ...where },
      data: { readAt: new Date() },
      select: { id: true },
    });
    if (updated.length > 0) {
      this.events.emit({
        type: "notification.read",
        recipients: [userId],
        data: { ids: updated.map((n) => n.id) },
      });
    }
  }
}
