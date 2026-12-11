import type { Queue } from "pg-boss";
import { z } from "zod";

interface QueueDef<S extends z.ZodType = z.ZodType> {
  name: string;
  schema: S;
  options?: Omit<Queue, "name">;
}

const defineQueue = <S extends z.ZodType>(def: QueueDef<S>) => def;

/** Dead-letter queues must be created before the queues that reference them. */
export const QUEUES = {
  "send-email.dead": defineQueue({
    name: "send-email.dead",
    schema: z.unknown(),
  }),
  "send-email": defineQueue({
    name: "send-email",
    schema: z.object({
      to: z.string().email(),
      subject: z.string().min(1),
      body: z.string(),
    }),
    options: { retryLimit: 5, retryDelay: 10, retryBackoff: true, deadLetter: "send-email.dead" },
  }),
} as const;

export type QueueName = keyof typeof QUEUES;
export type QueuePayload<K extends QueueName> = z.infer<(typeof QUEUES)[K]["schema"]>;
