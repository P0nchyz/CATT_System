import { z } from "zod";
import { archivoSchema } from "./archivos.js";

/** One authenticated websocket per browser tab; the server pushes `SocketEvent`s. */
export const SOCKET_PATH = "/api/ws";
export const MESSAGE_MAX = 2000;
export const MAX_MESSAGE_ATTACHMENTS = 5;
/** Messages one person may send in a minute. */
export const MESSAGES_PER_MINUTE = 20;
export const MESSAGES_PAGE_SIZE = 50;

/** Shown to everyone in a conversation: CATT personal may read any conversation. */
export const STAFF_ACCESS_NOTICE =
  "El personal del CATT puede leer cualquier conversación, y cada lectura queda registrada.";

export const CONVERSATION_KINDS = ["direct"] as const;
export const CONVERSATION_STATES = ["open", "closed"] as const;

export const sendMessageRequestSchema = z
  .object({
    body: z.string().trim().max(MESSAGE_MAX).default(""),
    archivoIds: z.array(z.uuid()).max(MAX_MESSAGE_ATTACHMENTS).default([]),
  })
  .refine((v) => v.body.length > 0 || v.archivoIds.length > 0, {
    message: "El mensaje no puede estar vacío",
  });
export const editMessageRequestSchema = z.object({
  body: z.string().trim().min(1).max(MESSAGE_MAX),
});
export const listMessagesQuerySchema = z.object({
  /** Messages older than this one (its id). */
  before: z.uuid().optional(),
});

const personSchema = z.object({
  userId: z.string(),
  name: z.string(),
  lastName: z.string(),
  secondLastName: z.string().nullable(),
});

export const messageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  authorId: z.string(),
  /** Empty when deleted. */
  body: z.string(),
  attachments: z.array(archivoSchema),
  createdAt: z.string(),
  edited: z.boolean(),
  deleted: z.boolean(),
});
export type Message = z.infer<typeof messageSchema>;

export const conversationSummarySchema = z.object({
  id: z.string(),
  kind: z.enum(CONVERSATION_KINDS),
  state: z.enum(CONVERSATION_STATES),
  participants: z.array(personSchema),
  originType: z.string(),
  originId: z.string(),
  createdAt: z.string(),
  lastMessageAt: z.string().nullable(),
});
export type ConversationSummary = z.infer<typeof conversationSummarySchema>;
export const conversationListSchema = z.object({ items: z.array(conversationSummarySchema) });
export type ConversationList = z.infer<typeof conversationListSchema>;

export const conversationDetailSchema = conversationSummarySchema.extend({
  /** The viewer takes part (personal reads without taking part and cannot write). */
  isParticipant: z.boolean(),
  staffNotice: z.string(),
});
export type ConversationDetail = z.infer<typeof conversationDetailSchema>;

export const messagePageSchema = z.object({
  /** Newest first. */
  items: z.array(messageSchema),
  hasMore: z.boolean(),
});
export type MessagePage = z.infer<typeof messagePageSchema>;

/** What the socket pushes to the people in a conversation. */
export const socketEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("message.created"), message: messageSchema }),
  z.object({ type: z.literal("message.updated"), message: messageSchema }),
  z.object({ type: z.literal("conversation.opened"), conversation: conversationSummarySchema }),
  z.object({ type: z.literal("conversation.closed"), conversationId: z.string() }),
]);
export type SocketEvent = z.infer<typeof socketEventSchema>;
