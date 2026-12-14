import { Injectable } from "@nestjs/common";
import {
  MAX_MESSAGE_ATTACHMENTS,
  MESSAGE_PREVIEW_MAX,
  MESSAGES_PAGE_SIZE,
  MESSAGES_PER_MINUTE,
  STAFF_ACCESS_NOTICE,
  fullName,
  type ConversationDetail,
  type ConversationList,
  type ConversationSummary,
  type Message,
  type MessagePage,
} from "@CATT_System/contracts";
import { Prisma, type UserType } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuditService, type AuditEntry } from "../../shared/audit/index.js";
import { DomainEvents } from "../../shared/events/index.js";
import { ArchivoService } from "../archivo/index.js";
import { NotificationRegistry, NotificationService } from "../notification/index.js";
import { ProfileService } from "../profile/index.js";
import { MessagingError } from "./messaging.errors.js";

export interface Viewer {
  userId: string;
  type: UserType;
}

const fileSelect = { id: true, filename: true, size: true, contentType: true } as const;
const personSelect = { name: true, lastName: true, secondLastName: true } as const;
const groupKey = (conversationId: string) => `conversation:${conversationId}`;
const lower = <T extends string>(s: T) => s.toLowerCase() as Lowercase<T>;
const fail = (code: ConstructorParameters<typeof MessagingError>[0], message: string) =>
  new MessagingError(code, message);

const conversationInclude = {
  participants: {
    include: { user: { select: { ...personSelect, avatarId: true } } },
    orderBy: { userId: "asc" },
  },
  messages: {
    select: {
      createdAt: true,
      authorId: true,
      body: true,
      deletedAt: true,
      _count: { select: { attachments: true } },
    },
    orderBy: { id: "desc" },
    take: 1,
  },
} satisfies Prisma.ConversationInclude;
type ConversationRow = Prisma.ConversationGetPayload<{ include: typeof conversationInclude }>;

const messageInclude = {
  attachments: { include: { archivo: { select: fileSelect } } },
} satisfies Prisma.MessageInclude;
type MessageRow = Prisma.MessageGetPayload<{ include: typeof messageInclude }>;

const toMessage = (m: MessageRow): Message => ({
  id: m.id,
  conversationId: m.conversationId,
  authorId: m.authorId,
  body: m.body,
  attachments: m.attachments.map((a) => a.archivo),
  createdAt: m.createdAt.toISOString(),
  edited: m.editedAt !== null && m.deletedAt === null,
  deleted: m.deletedAt !== null,
});

/** What goes into a summary besides the conversation: who may see which photo, and the content. */
interface SummaryContext {
  unreadCount?: number;
  /** Participants whose photo the viewer may see. */
  avatars?: ReadonlySet<string>;
  /** Include the last message (not for what personal sees of other people's conversations). */
  content?: boolean;
}

const toSummary = (c: ConversationRow, ctx: SummaryContext = {}): ConversationSummary => ({
  id: c.id,
  kind: lower(c.kind),
  state: lower(c.state),
  participants: c.participants.map((p) => ({
    userId: p.userId,
    name: p.user.name,
    lastName: p.user.lastName,
    secondLastName: p.user.secondLastName,
    avatarId: ctx.avatars?.has(p.userId) ? p.user.avatarId : null,
  })),
  originType: c.originType,
  originId: c.originId,
  createdAt: c.createdAt.toISOString(),
  lastMessageAt: c.messages[0]?.createdAt.toISOString() ?? null,
  lastMessage: ctx.content && c.messages[0] ? preview(c.messages[0]) : null,
  unreadCount: ctx.unreadCount ?? 0,
});

const preview = (m: ConversationRow["messages"][number]) => ({
  authorId: m.authorId,
  preview: m.deletedAt ? "" : m.body.replace(/\s+/g, " ").trim().slice(0, MESSAGE_PREVIEW_MAX),
  deleted: m.deletedAt !== null,
  attachments: m._count.attachments,
});

/**
 * Conversations and their messages. A conversation is opened by another domain when a request
 * is accepted (`openDirect`) and closed when that request ends or either side closes it.
 *  - participants read and write; a closed conversation is read-only;
 *  - personal may read any conversation (never write), and every such opening is audited;
 *  - a message is text and/or up to five files; its author may edit or delete it (the row stays as
 *    a tombstone with no text and no files); 20 messages per person per minute;
 *  - after saving, an event goes out so the websocket (and later notifications) can react.
 */
@Injectable()
export class MessagingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly archivos: ArchivoService,
    private readonly events: DomainEvents,
    private readonly notifications: NotificationService,
    private readonly profiles: ProfileService,
    registry: NotificationRegistry,
  ) {
    // One notification per conversation while unread; its count grows with each message.
    registry.register({
      event: "message.created",
      category: "mensaje",
      group: (e) => groupKey((e.data.message as Message).conversationId),
      render: async (e) => {
        const m = e.data.message as Message;
        const author = await this.prisma.user.findUnique({
          where: { id: m.authorId },
          select: personSelect,
        });
        return {
          title: `Mensajes nuevos de ${author ? fullName(author) : "otra persona"}`,
          body: "Tienes mensajes sin leer en esta conversación",
          url: `/mensajes/${m.conversationId}`,
          data: { conversationId: m.conversationId },
        };
      },
    });
    archivos.registerUsage(
      async (tx, id) => (await tx.messageAttachment.count({ where: { archivoId: id } })) > 0,
    );
    // An attachment can be read by the people of its conversation.
    archivos.registerReader(async (userId, archivoId) => {
      const found = await this.prisma.messageAttachment.findFirst({
        where: {
          archivoId,
          message: { conversation: { participants: { some: { userId } } } },
        },
      });
      return !!found;
    });
  }

  // ---------------------------------------------------- called by other domains

  /** Opens (once) the direct conversation of an accepted request. Call `announce` after commit. */
  openDirect(
    tx: Prisma.TransactionClient,
    origin: { type: string; id: string },
    userIds: [string, string],
    actorId: string,
  ): Promise<string> {
    return this.open(tx, "DIRECT", origin, userIds, actorId);
  }

  /** Opens (once) a conversation of several people, e.g. the chat of a channel. */
  openChannel(
    tx: Prisma.TransactionClient,
    origin: { type: string; id: string },
    userIds: string[],
    actorId: string,
  ): Promise<string> {
    return this.open(tx, "CHANNEL", origin, userIds, actorId);
  }

  private async open(
    tx: Prisma.TransactionClient,
    kind: "DIRECT" | "CHANNEL",
    origin: { type: string; id: string },
    userIds: string[],
    actorId: string,
  ): Promise<string> {
    const existing = await tx.conversation.findUnique({
      where: { originType_originId: { originType: origin.type, originId: origin.id } },
    });
    if (existing) return existing.id;
    const c = await tx.conversation.create({
      data: {
        kind,
        originType: origin.type,
        originId: origin.id,
        participants: { create: [...new Set(userIds)].map((userId) => ({ userId })) },
      },
    });
    await this.record(tx, actorId, "conversation.opened", c.id, { origin: origin.type });
    return c.id;
  }

  /** Closes the open conversations of ended requests; returns the ones that changed. */
  async closeByOrigin(
    tx: Prisma.TransactionClient,
    originType: string,
    originIds: string[],
    actorId: string,
  ): Promise<string[]> {
    const open = await tx.conversation.findMany({
      where: { originType, originId: { in: originIds }, state: "OPEN" },
      select: { id: true },
    });
    const ids = open.map((c) => c.id);
    if (ids.length === 0) return [];
    await tx.conversation.updateMany({
      where: { id: { in: ids } },
      data: { state: "CLOSED", closedAt: new Date() },
    });
    for (const id of ids) await this.record(tx, actorId, "conversation.closed", id, {});
    return ids;
  }

  /** Tells the people involved (after the transaction committed). */
  async announce(opened: string[], closed: string[]) {
    const ids = [...opened, ...closed];
    if (ids.length === 0) return;
    const rows = await this.prisma.conversation.findMany({
      where: { id: { in: ids } },
      include: conversationInclude,
    });
    for (const c of rows) {
      const recipients = c.participants.map((p) => p.userId);
      if (opened.includes(c.id)) {
        this.events.emit({
          type: "conversation.opened",
          recipients,
          data: { conversation: toSummary(c) },
        });
      }
      if (closed.includes(c.id)) {
        this.events.emit({
          type: "conversation.closed",
          recipients,
          data: { conversationId: c.id },
        });
      }
    }
  }

  // ---------------------------------------------------- reading

  /** The conversation of each origin (when one was opened). */
  async idsByOrigin(originType: string, originIds: string[]): Promise<Map<string, string>> {
    const rows = await this.prisma.conversation.findMany({
      where: { originType, originId: { in: originIds } },
      select: { id: true, originId: true },
    });
    return new Map(rows.map((r) => [r.originId, r.id]));
  }

  async mine(viewer: Viewer): Promise<ConversationList> {
    const userId = viewer.userId;
    const rows = await this.prisma.conversation.findMany({
      where: { participants: { some: { userId } } },
      include: conversationInclude,
    });
    const unread = await this.unreadCounts(rows, userId);
    const avatars = await this.visibleAvatars(rows, viewer);
    return { items: this.sorted(rows, unread, avatars, true) };
  }

  /** Personal only: every conversation (no content). */
  async all(): Promise<ConversationList> {
    const rows = await this.prisma.conversation.findMany({ include: conversationInclude });
    return { items: this.sorted(rows) };
  }

  async get(id: string, viewer: Viewer): Promise<ConversationDetail> {
    const c = await this.visible(id, viewer);
    const unread = await this.unreadCounts([c], viewer.userId);
    const isParticipant = c.participants.some((p) => p.userId === viewer.userId);
    return {
      ...toSummary(c, {
        unreadCount: unread.get(c.id),
        avatars: await this.visibleAvatars([c], viewer),
        content: true,
      }),
      isParticipant,
      staffNotice: STAFF_ACCESS_NOTICE,
      reads: isParticipant
        ? c.participants
            .filter((p) => p.userId !== viewer.userId)
            .map((p) => ({ userId: p.userId, lastReadAt: p.lastReadAt.toISOString() }))
        : [],
    };
  }

  /** Newest first. Personal opening a conversation (first page) is recorded. */
  async messages(id: string, viewer: Viewer, before?: string): Promise<MessagePage> {
    const c = await this.visible(id, viewer);
    const isParticipant = c.participants.some((p) => p.userId === viewer.userId);
    if (!isParticipant && !before) {
      await this.prisma.$transaction((tx) =>
        this.record(tx, viewer.userId, "conversation.read_by_staff", id, {}),
      );
    }
    const rows = await this.prisma.message.findMany({
      where: { conversationId: id, ...(before && { id: { lt: before } }) },
      orderBy: { id: "desc" },
      take: MESSAGES_PAGE_SIZE + 1,
      include: messageInclude,
    });
    return {
      items: rows.slice(0, MESSAGES_PAGE_SIZE).map(toMessage),
      hasMore: rows.length > MESSAGES_PAGE_SIZE,
    };
  }

  // ---------------------------------------------------- writing

  async send(userId: string, id: string, input: { body: string; archivoIds: string[] }) {
    const message = await this.prisma.$transaction(async (tx) => {
      await this.lockOpenParticipant(tx, id, userId);
      const recent = await tx.message.count({
        where: { authorId: userId, createdAt: { gt: new Date(Date.now() - 60_000) } },
      });
      if (recent >= MESSAGES_PER_MINUTE) {
        throw fail("rate_limited", "Estás enviando demasiados mensajes: espera un momento");
      }
      if (
        new Set(input.archivoIds).size !== input.archivoIds.length ||
        input.archivoIds.length > MAX_MESSAGE_ATTACHMENTS
      ) {
        throw fail("archivo_invalid", "Archivos no válidos");
      }
      for (const archivoId of input.archivoIds) {
        const archivo = await tx.archivo.findUnique({ where: { id: archivoId } });
        if (
          !archivo ||
          archivo.uploadedById !== userId ||
          (await this.archivos.isUsed(tx, archivoId))
        ) {
          throw fail("archivo_invalid", "El archivo no es válido");
        }
      }
      const created = await tx.message.create({
        data: {
          conversationId: id,
          authorId: userId,
          body: input.body,
          attachments: { create: input.archivoIds.map((archivoId) => ({ archivoId })) },
        },
        include: messageInclude,
      });
      await this.record(tx, userId, "message.sent", created.id, { conversationId: id });
      return created;
    });
    await this.push("message.created", message);
    return toMessage(message);
  }

  async edit(userId: string, messageId: string, body: string) {
    const message = await this.prisma.$transaction(async (tx) => {
      const m = await this.ownMessage(tx, userId, messageId);
      const updated = await tx.message.update({
        where: { id: m.id },
        data: { body, editedAt: new Date() },
        include: messageInclude,
      });
      await this.record(tx, userId, "message.edited", m.id, { conversationId: m.conversationId });
      return updated;
    });
    await this.push("message.updated", message);
    return toMessage(message);
  }

  /** Blanks the text and removes the files, leaving a tombstone. */
  async remove(userId: string, messageId: string) {
    const { message, keys } = await this.prisma.$transaction(async (tx) => {
      const m = await this.ownMessage(tx, userId, messageId);
      const files = await tx.messageAttachment.findMany({ where: { messageId } });
      await tx.messageAttachment.deleteMany({ where: { messageId } });
      const keys: string[] = [];
      for (const f of files) {
        const key = await this.archivos.discard(tx, f.archivoId);
        if (key) keys.push(key);
      }
      const updated = await tx.message.update({
        where: { id: m.id },
        data: { body: "", deletedAt: new Date() },
        include: messageInclude,
      });
      await this.record(tx, userId, "message.deleted", m.id, { conversationId: m.conversationId });
      return { message: updated, keys };
    });
    await this.archivos.purge(keys);
    await this.push("message.updated", message);
    return toMessage(message);
  }

  /** The participant has seen the conversation up to now: clears its unread count and notification. */
  async markRead(userId: string, id: string) {
    const { count } = await this.prisma.conversationParticipant.updateMany({
      where: { conversationId: id, userId },
      data: { lastReadAt: new Date() },
    });
    if (count === 0) throw fail("not_found", "La conversación no existe");
    await this.notifications.markGroupRead(userId, groupKey(id));
    // The others see "Visto" appear.
    const others = await this.prisma.conversationParticipant.findMany({
      where: { conversationId: id, userId: { not: userId } },
    });
    this.events.emit({
      type: "data.changed",
      recipients: others.map((o) => o.userId),
      actorId: userId,
      data: { topics: [`conversation:${id}`] },
    });
  }

  /** Either participant may end the conversation; it stays readable. */
  async close(userId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.lockOpenParticipant(tx, id, userId);
      await tx.conversation.update({
        where: { id },
        data: { state: "CLOSED", closedAt: new Date() },
      });
      await this.record(tx, userId, "conversation.closed", id, {});
    });
    await this.announce([], [id]);
  }

  // ---------------------------------------------------- internals

  /** Messages from others after the viewer's read marker, per conversation (0 if not a participant). */
  private async unreadCounts(rows: ConversationRow[], userId: string) {
    const counts = await Promise.all(
      rows.map(async (c) => {
        const me = c.participants.find((p) => p.userId === userId);
        if (!me) return [c.id, 0] as const;
        const n = await this.prisma.message.count({
          where: {
            conversationId: c.id,
            authorId: { not: userId },
            deletedAt: null,
            createdAt: { gt: me.lastReadAt },
          },
        });
        return [c.id, n] as const;
      }),
    );
    return new Map(counts);
  }

  /** The participants (of these conversations) whose photo the viewer may see. */
  private async visibleAvatars(rows: ConversationRow[], viewer: Viewer) {
    const withPhoto = new Map<string, true>();
    for (const c of rows)
      for (const p of c.participants) if (p.user.avatarId) withPhoto.set(p.userId, true);
    const allowed = new Set<string>();
    for (const id of withPhoto.keys()) {
      if (await this.profiles.canView(viewer, id)) allowed.add(id);
    }
    return allowed;
  }

  private sorted(
    rows: ConversationRow[],
    unread = new Map<string, number>(),
    avatars?: ReadonlySet<string>,
    content = false,
  ) {
    return rows
      .map((c) => toSummary(c, { unreadCount: unread.get(c.id), avatars, content }))
      .sort((a, b) =>
        (b.lastMessageAt ?? b.createdAt).localeCompare(a.lastMessageAt ?? a.createdAt),
      );
  }

  /** The conversation, if the viewer takes part or is personal. */
  private async visible(id: string, viewer: Viewer) {
    const c = await this.prisma.conversation.findUnique({
      where: { id },
      include: conversationInclude,
    });
    const allowed =
      c &&
      (viewer.type === "PERSONAL_CATT" || c.participants.some((p) => p.userId === viewer.userId));
    if (!c || !allowed) throw fail("not_found", "La conversación no existe");
    return c;
  }

  private async lockOpenParticipant(tx: Prisma.TransactionClient, id: string, userId: string) {
    const rows = await tx.$queryRaw<{ state: string }[]>`
      SELECT state::text FROM conversations WHERE id = ${id}::uuid FOR UPDATE`;
    const member = await tx.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId: id, userId } },
    });
    if (rows.length === 0 || !member) throw fail("not_found", "La conversación no existe");
    if (rows[0]!.state !== "OPEN")
      throw fail("conversation_closed", "La conversación está cerrada");
  }

  private async ownMessage(tx: Prisma.TransactionClient, userId: string, messageId: string) {
    const m = await tx.message.findUnique({ where: { id: messageId } });
    if (!m) throw fail("not_found", "El mensaje no existe");
    await this.lockOpenParticipant(tx, m.conversationId, userId);
    if (m.authorId !== userId) throw fail("not_author", "Solo quien lo escribió puede cambiarlo");
    const fresh = await tx.message.findUniqueOrThrow({ where: { id: messageId } });
    if (fresh.deletedAt) throw fail("message_deleted", "El mensaje fue eliminado");
    return fresh;
  }

  private async push(type: "message.created" | "message.updated", row: MessageRow) {
    const members = await this.prisma.conversationParticipant.findMany({
      where: { conversationId: row.conversationId },
    });
    this.events.emit({
      type,
      recipients: members.map((m) => m.userId),
      actorId: row.authorId,
      data: { message: toMessage(row) },
    });
  }

  private record(
    tx: Prisma.TransactionClient,
    actorId: string,
    action: string,
    entityId: string,
    metadata: NonNullable<AuditEntry["metadata"]>,
  ) {
    return this.audit.record(tx, {
      actorId,
      action,
      entityType: action.startsWith("message") ? "message" : "conversation",
      entityId,
      metadata,
    });
  }
}
