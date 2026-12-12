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
 * reference them (object order). Empty for now: the first jobs arrive with push notifications.
 *
 * Example:
 *   "push.dead": defineQueue({ name: "push.dead", schema: z.unknown() }),
 *   push: defineQueue({ name: "push", schema: z.object({ ... }), options: { deadLetter: "push.dead" } }),
 */
export const QUEUES = {} as const satisfies Record<string, QueueDef>;

export type QueueName = keyof typeof QUEUES;
export type QueuePayload<K extends QueueName> = z.infer<(typeof QUEUES)[K]["schema"]>;
