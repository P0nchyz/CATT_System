import { Injectable } from "@nestjs/common";
import type { UserType } from "../../generated/prisma/client.js";
import type { DomainEvent } from "../../shared/events/index.js";

/** The person a notification is rendered for (the same event can read differently to each). */
export interface Recipient {
  userId: string;
  type: UserType;
}

/** What the person reads. Spanish, written once; `data` carries ids only (never message text). */
export interface NotificationText {
  title: string;
  body: string;
  /** A path of the web app. */
  url: string;
  data?: Record<string, unknown>;
}

/**
 * How one domain event becomes notifications. Registered by the domain that owns the event, in its
 * constructor (the same way `ArchivoService.registerReader` works); the core knows no domain.
 */
export interface NotificationRule {
  /** `DomainEvent.type` this rule reacts to. */
  event: string;
  /** `protocolo`, `propuesta`, `mensaje`...: for filtering and, later, preferences. */
  category: string;
  /** Who is told. Default: `event.recipients`. Only active accounts are kept; the actor never is. */
  recipients?: (event: DomainEvent) => string[] | Promise<string[]>;
  render: (event: DomainEvent, to: Recipient) => NotificationText | Promise<NotificationText>;
  /** While unread, events with the same key update one row (its `count`) instead of adding rows. */
  group?: (event: DomainEvent) => string;
  /** A repeat of the same key for the same user is ignored (scheduled reminders). */
  dedupe?: (event: DomainEvent) => string;
}

@Injectable()
export class NotificationRegistry {
  private readonly rules = new Map<string, NotificationRule[]>();

  register(rule: NotificationRule) {
    this.rules.set(rule.event, [...(this.rules.get(rule.event) ?? []), rule]);
  }

  rulesFor(event: string): NotificationRule[] {
    return this.rules.get(event) ?? [];
  }
}
