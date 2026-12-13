import { z } from "zod";
import { conversationSummarySchema, messageSchema } from "./messages.js";
import { notificationSchema } from "./notifications.js";

/** One authenticated websocket per browser tab; the server pushes `SocketEvent`s. */
export const SOCKET_PATH = "/api/ws";

/** What the socket pushes to the people concerned. */
export const socketEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("message.created"), message: messageSchema }),
  z.object({ type: z.literal("message.updated"), message: messageSchema }),
  z.object({ type: z.literal("conversation.opened"), conversation: conversationSummarySchema }),
  z.object({ type: z.literal("conversation.closed"), conversationId: z.string() }),
  z.object({ type: z.literal("notification.created"), notification: notificationSchema }),
  /** Other tabs of the same person: these notifications were read. */
  z.object({ type: z.literal("notification.read"), ids: z.array(z.string()) }),
  /**
   * Something the person can see changed: pages showing one of these topics reload their data
   * (`canal:<id>`, `protocolo:<id>`, `canales`, `agenda`, `grupos`, `admin:users`).
   */
  z.object({ type: z.literal("data.changed"), topics: z.array(z.string()) }),
]);
export type SocketEvent = z.infer<typeof socketEventSchema>;
