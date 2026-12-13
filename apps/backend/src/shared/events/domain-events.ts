import { Injectable, Logger } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma/client.js";
import type { PrismaService } from "../../prisma/prisma.service.js";

/**
 * Something that happened, told after it was saved. `recipients` are the users it concerns
 * (`actorId`, who caused it, is never notified of their own action). Listeners: the websocket
 * (pushes some types to the recipients) and the notification module (its rules).
 */
export interface DomainEvent {
  type: string;
  recipients: string[];
  actorId?: string;
  data: Record<string, unknown>;
}
export type DomainEventHandler = (event: DomainEvent) => void | Promise<void>;

/** In-process publish/subscribe. A failing handler never affects the code that emitted. */
@Injectable()
export class DomainEvents {
  private readonly logger = new Logger(DomainEvents.name);
  private readonly handlers: DomainEventHandler[] = [];
  private readonly running = new Set<Promise<void>>();
  private readonly queued = new WeakMap<object, DomainEvent[]>();

  on(handler: DomainEventHandler) {
    this.handlers.push(handler);
  }

  emit(event: DomainEvent) {
    for (const handler of this.handlers) {
      const running = Promise.resolve()
        .then(() => handler(event))
        .catch((error: unknown) => this.logger.error(`Handler failed for ${event.type}`, error))
        .finally(() => this.running.delete(running));
      this.running.add(running);
    }
  }

  /**
   * Runs `fn` in a transaction. Events passed to `queue(tx, ...)` inside it go out only after the
   * commit (and never if it rolls back), so listeners always see the saved data.
   */
  async transaction<T>(
    prisma: PrismaService,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    const pending: DomainEvent[] = [];
    const result = await prisma.$transaction(async (tx) => {
      this.queued.set(tx, pending);
      return fn(tx);
    });
    for (const event of pending) this.emit(event);
    return result;
  }

  /** Holds the event until the transaction `tx` (opened with `transaction`) commits. */
  queue(tx: object, event: DomainEvent) {
    const pending = this.queued.get(tx);
    if (!pending) throw new Error(`queue(${event.type}) outside DomainEvents.transaction`);
    pending.push(event);
  }

  /** Resolves when every handler started so far (and those they trigger) has finished. */
  async idle() {
    while (this.running.size > 0) await Promise.all([...this.running]);
  }
}
