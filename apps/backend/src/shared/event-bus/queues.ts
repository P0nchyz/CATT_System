import type { Queue } from "pg-boss";
import { z } from "zod";

export interface QueueDef<S extends z.ZodType = z.ZodType> {
  name: string;
  schema: S;
  options?: Omit<Queue, "name">;
}

export const defineQueue = <S extends z.ZodType>(def: QueueDef<S>) => def;

/**
 * Registry of job queues. Dead-letter queues must be declared before the queues that
 * reference them (object order).
 */
export const QUEUES = {
  "notification.push.dead": defineQueue({ name: "notification.push.dead", schema: z.unknown() }),
  /** One Web Push to one browser for one notification (the worker loads both from the database). */
  "notification.push": defineQueue({
    name: "notification.push",
    schema: z.object({ subscriptionId: z.uuid(), notificationId: z.uuid() }),
    options: {
      deadLetter: "notification.push.dead",
      retryLimit: 3,
      retryDelay: 30,
      retryBackoff: true,
    },
  }),
  /** A scanner of the scheduler is due (cron, or asked for after the demo clock moved). */
  "scheduler.run": defineQueue({
    name: "scheduler.run",
    schema: z.object({ name: z.string().min(1) }),
  }),
} as const satisfies Record<string, QueueDef>;

export type QueueName = keyof typeof QUEUES;
export type QueuePayload<K extends QueueName> = z.infer<(typeof QUEUES)[K]["schema"]>;
