import { Injectable } from "@nestjs/common";
import {
  AVISO_FEED_IMAGE_WIDTH,
  MAX_AVISO_FILES,
  type Archivo,
  type Aviso,
  type AvisoAudience,
  type AvisoPage,
  type createAvisoRequestSchema,
  type updateAvisoRequestSchema,
} from "@CATT_System/contracts";
import type { z } from "zod";
import { Prisma, type UserType } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuditService } from "../../shared/audit/index.js";
import { ClockService, fromDbDate, toDbDate } from "../../shared/clock/index.js";
import { DomainEvents } from "../../shared/events/index.js";
import { ArchivoService } from "../archivo/index.js";
import { NotificationRegistry, staffIds } from "../notification/index.js";
import { AvisoError } from "./aviso.errors.js";

type CreateInput = z.output<typeof createAvisoRequestSchema>;
type UpdateInput = z.output<typeof updateAvisoRequestSchema>;

export interface Viewer {
  userId: string;
  type: UserType;
}

const userSelect = { name: true, lastName: true, secondLastName: true } as const;
const fileSelect = { id: true, filename: true, size: true, contentType: true } as const;
const include = {
  author: { select: userSelect },
  imagen: { select: fileSelect },
  imagenFeed: { select: fileSelect },
  archivos: { include: { archivo: { select: fileSelect } }, orderBy: { createdAt: "asc" } },
} satisfies Prisma.AvisoInclude;
type Row = Prisma.AvisoGetPayload<{ include: typeof include }>;

const fail = (code: ConstructorParameters<typeof AvisoError>[0], message: string) =>
  new AvisoError(code, message);
const lower = <T extends string>(s: T) => s.toLowerCase() as Lowercase<T>;
const upper = <T extends string>(s: T) => s.toUpperCase() as Uppercase<T>;
const file = (f: Archivo): Archivo => ({
  id: f.id,
  filename: f.filename,
  size: f.size,
  contentType: f.contentType,
});

/**
 * Announcements from personal_CATT, shown in a feed (pinned first, then newest).
 *  - `audience` empty = every role; personal sees every post;
 *  - readers do not see a post after its `expiresOn` day (the institution's calendar day);
 *    personal still does, flagged `expired`;
 *  - publishing may notify the audience (inbox and push); editing never does;
 *  - one image: the original is kept and a smaller WebP copy is made for the feed;
 *  - deleting removes the post and its files.
 */
@Injectable()
export class AvisoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly archivos: ArchivoService,
    private readonly clock: ClockService,
    private readonly events: DomainEvents,
    notifications: NotificationRegistry,
  ) {
    archivos.registerUsage(async (tx, id) => {
      const n = await tx.aviso.count({
        where: {
          OR: [{ imagenId: id }, { imagenFeedId: id }, { archivos: { some: { archivoId: id } } }],
        },
      });
      return n > 0;
    });
    // The files of a post can be read by whoever may see the post.
    archivos.registerReader(async (userId, archivoId) => {
      const aviso = await this.prisma.aviso.findFirst({
        where: {
          OR: [
            { imagenId: archivoId },
            { imagenFeedId: archivoId },
            { archivos: { some: { archivoId } } },
          ],
        },
      });
      if (!aviso) return false;
      const user = await this.prisma.user.findUnique({ where: { id: userId } });
      return !!user && this.visible({ userId, type: user.type }, aviso, await this.clock.today());
    });
    notifications.register({
      event: "aviso.published",
      category: "aviso",
      render: async (e) => {
        const aviso = await this.prisma.aviso.findUnique({
          where: { id: String(e.data.avisoId) },
          select: { title: true },
        });
        return {
          title: "Nuevo aviso",
          body: aviso?.title ?? "Hay un aviso nuevo",
          url: `/avisos/${String(e.data.avisoId)}`,
          data: { avisoId: e.data.avisoId },
        };
      },
    });
  }

  // -------------------------------------------------------------------- read

  private visible(
    viewer: Viewer,
    aviso: { audience: UserType[]; expiresOn: Date | null },
    today: string,
  ) {
    if (viewer.type === "PERSONAL_CATT") return true;
    if (aviso.expiresOn && fromDbDate(aviso.expiresOn) < today) return false;
    return aviso.audience.length === 0 || aviso.audience.includes(viewer.type);
  }

  async list(
    viewer: Viewer,
    query: { limit: number; offset: number; manage: boolean },
  ): Promise<AvisoPage> {
    const staff = viewer.type === "PERSONAL_CATT";
    if (query.manage && !staff) throw fail("not_staff", "Solo el personal administra los avisos");
    const today = await this.clock.today();
    const where: Prisma.AvisoWhereInput[] = [];
    if (!query.manage) {
      where.push({ OR: [{ expiresOn: null }, { expiresOn: { gte: toDbDate(today) } }] });
    }
    if (!staff) {
      where.push({ OR: [{ audience: { isEmpty: true } }, { audience: { has: viewer.type } }] });
    }
    const rows = await this.prisma.aviso.findMany({
      where: { AND: where },
      include,
      orderBy: [{ pinned: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      skip: query.offset,
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    return {
      items: page.map((r) => this.view(r, today)),
      nextOffset: rows.length > query.limit ? query.offset + query.limit : null,
    };
  }

  async get(viewer: Viewer, id: string): Promise<Aviso> {
    const row = await this.prisma.aviso.findUnique({ where: { id }, include });
    const today = await this.clock.today();
    if (!row || !this.visible(viewer, row, today)) throw fail("not_found", "Aviso no encontrado");
    return this.view(row, today);
  }

  private view(r: Row, today: string): Aviso {
    return {
      id: r.id,
      title: r.title,
      body: r.body,
      audience: r.audience.map((a) => lower(a)) as AvisoAudience[],
      pinned: r.pinned,
      expiresOn: r.expiresOn ? fromDbDate(r.expiresOn) : null,
      expired: !!r.expiresOn && fromDbDate(r.expiresOn) < today,
      author: { userId: r.authorId, ...r.author },
      createdAt: r.createdAt.toISOString(),
      editedAt: r.editedAt?.toISOString() ?? null,
      image:
        r.imagen && r.imagenFeed ? { feed: file(r.imagenFeed), original: file(r.imagen) } : null,
      archivos: r.archivos.map((a) => file(a.archivo)),
    };
  }

  // ------------------------------------------------------------------- write

  /** A file the actor uploaded, of the right kind and not attached to anything yet. */
  private async checkFile(
    tx: Prisma.TransactionClient | PrismaService,
    actorId: string,
    id: string,
    kind: "image" | "pdf",
  ) {
    const a = await tx.archivo.findUnique({ where: { id } });
    const right =
      kind === "image" ? a?.contentType.startsWith("image/") : a?.contentType === "application/pdf";
    if (
      !a ||
      a.uploadedById !== actorId ||
      !right ||
      (await this.archivos.isUsed(tx as Prisma.TransactionClient, id))
    ) {
      throw fail("archivo_invalid", "El archivo no es válido");
    }
  }

  /** Users a post concerns: its audience (every active-or-not account of those roles) and staff. */
  private async audienceIds(audience: UserType[]) {
    const rows = await this.prisma.user.findMany({
      where: { deletedAt: null, ...(audience.length ? { type: { in: audience } } : {}) },
      select: { id: true },
    });
    return [...new Set([...rows.map((r) => r.id), ...(await staffIds(this.prisma))])];
  }

  private async changed(audience: UserType[], actorId: string) {
    this.events.emit({
      type: "data.changed",
      recipients: await this.audienceIds(audience),
      actorId,
      data: { topics: ["avisos"] },
    });
  }

  async create(viewer: Viewer, input: CreateInput): Promise<Aviso> {
    const actorId = viewer.userId;
    const audience = input.audience.map((a) => upper(a));
    if (input.archivoIds.length > MAX_AVISO_FILES) {
      throw fail("too_many_files", `Máximo ${MAX_AVISO_FILES} archivos`);
    }
    if (new Set(input.archivoIds).size !== input.archivoIds.length) {
      throw fail("archivo_invalid", "El archivo no es válido");
    }
    for (const id of input.archivoIds) await this.checkFile(this.prisma, actorId, id, "pdf");
    let feed: Archivo | null = null;
    if (input.imageId) {
      await this.checkFile(this.prisma, actorId, input.imageId, "image");
      feed = await this.archivos.rendition(actorId, input.imageId, AVISO_FEED_IMAGE_WIDTH);
    }
    const id = await this.prisma.$transaction(async (tx) => {
      const row = await tx.aviso.create({
        data: {
          authorId: actorId,
          title: input.title,
          body: input.body,
          audience,
          pinned: input.pinned,
          expiresOn: input.expiresOn ? toDbDate(input.expiresOn) : null,
          imagenId: input.imageId,
          imagenFeedId: feed?.id ?? null,
          archivos: { create: input.archivoIds.map((archivoId) => ({ archivoId })) },
        },
      });
      await this.audit.record(tx, {
        actorId,
        action: "aviso.created",
        entityType: "aviso",
        entityId: row.id,
        metadata: { title: row.title, audience: input.audience, notify: input.notify },
      });
      return row.id;
    });
    if (input.notify) {
      this.events.emit({
        type: "aviso.published",
        recipients: (await this.audienceIds(audience)).filter((u) => u !== actorId),
        actorId,
        data: { avisoId: id },
      });
    }
    await this.changed(audience, actorId);
    return this.get(viewer, id);
  }

  async update(viewer: Viewer, id: string, input: UpdateInput): Promise<Aviso> {
    const actorId = viewer.userId;
    const current = await this.prisma.aviso.findUnique({ where: { id }, include });
    if (!current) throw fail("not_found", "Aviso no encontrado");

    const keptFiles = new Set(current.archivos.map((a) => a.archivoId));
    const wanted = input.archivoIds ?? [...keptFiles];
    if (wanted.length > MAX_AVISO_FILES)
      throw fail("too_many_files", `Máximo ${MAX_AVISO_FILES} archivos`);
    if (new Set(wanted).size !== wanted.length)
      throw fail("archivo_invalid", "El archivo no es válido");
    const added = wanted.filter((a) => !keptFiles.has(a));
    const removed = [...keptFiles].filter((a) => !wanted.includes(a));
    for (const a of added) await this.checkFile(this.prisma, actorId, a, "pdf");

    const newImage = input.imageId !== undefined && input.imageId !== current.imagenId;
    let feed: Archivo | null = null;
    if (newImage && input.imageId) {
      await this.checkFile(this.prisma, actorId, input.imageId, "image");
      feed = await this.archivos.rendition(actorId, input.imageId, AVISO_FEED_IMAGE_WIDTH);
    }

    const audience = input.audience?.map((a) => upper(a));
    const keys = await this.prisma.$transaction(async (tx) => {
      const data: Prisma.AvisoUncheckedUpdateInput = { editedAt: new Date() };
      if (input.title !== undefined) data.title = input.title;
      if (input.body !== undefined) data.body = input.body;
      if (audience) data.audience = audience;
      if (input.pinned !== undefined) data.pinned = input.pinned;
      if (input.expiresOn !== undefined) {
        data.expiresOn = input.expiresOn ? toDbDate(input.expiresOn) : null;
      }
      if (newImage) {
        data.imagenId = input.imageId ?? null;
        data.imagenFeedId = feed?.id ?? null;
      }
      await tx.aviso.update({ where: { id }, data });
      if (removed.length)
        await tx.avisoArchivo.deleteMany({ where: { avisoId: id, archivoId: { in: removed } } });
      for (const archivoId of added) {
        if (await this.archivos.isUsed(tx, archivoId))
          throw fail("archivo_invalid", "El archivo no es válido");
        await tx.avisoArchivo.create({ data: { avisoId: id, archivoId } });
      }
      const discard = [...removed];
      if (newImage) {
        discard.push(...[current.imagenId, current.imagenFeedId].filter((x): x is string => !!x));
      }
      await this.audit.record(tx, {
        actorId,
        action: "aviso.updated",
        entityType: "aviso",
        entityId: id,
        metadata: { fields: Object.keys(input) },
      });
      return Promise.all(discard.map((a) => this.archivos.discard(tx, a)));
    });
    await this.archivos.purge(keys);
    await this.changed([...new Set([...current.audience, ...(audience ?? [])])], actorId);
    return this.get(viewer, id);
  }

  async remove(viewer: Viewer, id: string): Promise<void> {
    const actorId = viewer.userId;
    const row = await this.prisma.aviso.findUnique({ where: { id }, include });
    if (!row) throw fail("not_found", "Aviso no encontrado");
    const files = [row.imagenId, row.imagenFeedId, ...row.archivos.map((a) => a.archivoId)].filter(
      (x): x is string => !!x,
    );
    const keys = await this.prisma.$transaction(async (tx) => {
      await tx.aviso.delete({ where: { id } });
      await this.audit.record(tx, {
        actorId,
        action: "aviso.deleted",
        entityType: "aviso",
        entityId: id,
        metadata: { title: row.title },
      });
      return Promise.all(files.map((a) => this.archivos.discard(tx, a)));
    });
    await this.archivos.purge(keys);
    await this.changed(row.audience, actorId);
  }
}
