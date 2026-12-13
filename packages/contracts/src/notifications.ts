import { z } from "zod";

export const NOTIFICATIONS_PAGE_SIZE = 30;

export const notificationSchema = z.object({
  id: z.string(),
  /** The event that caused it, e.g. `inquiry.received`. */
  type: z.string(),
  /** Groups types for filtering and (later) preferences: `protocolo`, `propuesta`, `mensaje`... */
  category: z.string(),
  title: z.string(),
  body: z.string(),
  /** Where it leads, a path of the web app. */
  url: z.string(),
  /** More than one when several events were grouped while unread (messages of a conversation). */
  count: z.number().int(),
  createdAt: z.string(),
  read: z.boolean(),
});
export type Notification = z.infer<typeof notificationSchema>;

export const notificationPageSchema = z.object({
  /** Newest first. */
  items: z.array(notificationSchema),
  hasMore: z.boolean(),
});
export type NotificationPage = z.infer<typeof notificationPageSchema>;

export const listNotificationsQuerySchema = z.object({
  /** Older than this notification (its id). */
  before: z.uuid().optional(),
  unread: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

export const unreadCountSchema = z.object({ count: z.number().int() });
export type UnreadCount = z.infer<typeof unreadCountSchema>;
