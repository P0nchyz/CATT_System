import { Injectable, Logger } from "@nestjs/common";

/**
 * Something that happened, told after it was saved. `recipients` are the users it concerns.
 * The notification module (to come) will listen here; today only the websocket does.
 */
export interface DomainEvent {
  type: string;
  recipients: string[];
  data: Record<string, unknown>;
}
export type DomainEventHandler = (event: DomainEvent) => void | Promise<void>;

/** In-process publish/subscribe. A failing handler never affects the code that emitted. */
@Injectable()
export class DomainEvents {
  private readonly logger = new Logger(DomainEvents.name);
  private readonly handlers: DomainEventHandler[] = [];

  on(handler: DomainEventHandler) {
    this.handlers.push(handler);
  }

  emit(event: DomainEvent) {
    for (const handler of this.handlers) {
      Promise.resolve()
        .then(() => handler(event))
        .catch((error: unknown) => this.logger.error(`Handler failed for ${event.type}`, error));
    }
  }
}
