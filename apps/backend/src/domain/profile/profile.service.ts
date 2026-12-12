import { Injectable } from "@nestjs/common";
import type { Profile } from "@CATT_System/contracts";
import { MAX_CONTACTS } from "@CATT_System/contracts";
import { Prisma, type UserType } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuditService } from "../../shared/audit/index.js";
import { ArchivoService } from "../archivo/index.js";
import { ProfileError } from "./profile.errors.js";

const IMAGE_PREFIX = "image/";
const fail = (code: ConstructorParameters<typeof ProfileError>[0], message: string) =>
  new ProfileError(code, message);

/** Extra reason (besides the type rules) for a viewer to see a profile; domains register theirs. */
export type ProfileRelation = (viewerId: string, targetId: string) => Promise<boolean>;

export interface ProfileViewer {
  userId: string;
  type: UserType;
}

const lower = <T extends string>(s: T) => s.toLowerCase() as Lowercase<T>;

/**
 * Own profile (view and edit) and other people's (view, only what the owner made public).
 *  - alumnos cannot change their name (it is tied to their boleta);
 *  - contact lists are replaced as a whole: exactly one primary email and phone, and alumnos
 *    keep at least one of each;
 *  - who may see a profile: the owner and personal always, alumnos see profesores, profesores see
 *    profesores; any other pair needs a relation registered by a domain (e.g. a shared protocolo).
 */
@Injectable()
export class ProfileService {
  private readonly relations: ProfileRelation[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly archivos: ArchivoService,
  ) {
    archivos.registerUsage(
      async (tx, id) => (await tx.user.count({ where: { avatarId: id } })) > 0,
    );
    // An avatar can be read by whoever may see its owner's profile.
    archivos.registerReader(async (userId, archivoId) => {
      const owner = await this.prisma.user.findUnique({ where: { avatarId: archivoId } });
      return !!owner && (await this.canView({ userId, type: await this.typeOf(userId) }, owner.id));
    });
  }

  registerRelation(relation: ProfileRelation) {
    this.relations.push(relation);
  }

  private async typeOf(userId: string): Promise<UserType> {
    return (await this.prisma.user.findUniqueOrThrow({ where: { id: userId } })).type;
  }

  async canView(viewer: ProfileViewer, targetId: string): Promise<boolean> {
    if (viewer.userId === targetId || viewer.type === "PERSONAL_CATT") return true;
    const target = await this.prisma.user.findFirst({ where: { id: targetId, deletedAt: null } });
    if (!target) return false;
    if (target.type === "PROFESOR" && (viewer.type === "ALUMNO" || viewer.type === "PROFESOR")) {
      return true;
    }
    for (const relation of this.relations) {
      if (await relation(viewer.userId, targetId)) return true;
    }
    return false;
  }

  async get(viewer: ProfileViewer, targetId: string): Promise<Profile> {
    if (!(await this.canView(viewer, targetId))) throw fail("not_found", "Perfil no encontrado");
    return this.load(
      targetId,
      viewer.userId === targetId || viewer.type === "PERSONAL_CATT",
      viewer.userId === targetId,
    );
  }

  async updateNames(
    userId: string,
    input: { name?: string; lastName?: string; secondLastName?: string | null },
  ) {
    await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findFirstOrThrow({ where: { id: userId, deletedAt: null } });
      if (user.type === "ALUMNO") {
        throw fail("name_locked", "Los alumnos no pueden cambiar su nombre");
      }
      await tx.user.update({ where: { id: userId }, data: input });
      await this.record(tx, userId, "profile.names_updated", { fields: Object.keys(input) });
    });
  }

  async setEmails(
    userId: string,
    items: { id?: string; email: string; label: string; isPrimary: boolean; isPublic: boolean }[],
  ) {
    await this.setContacts(
      userId,
      "email",
      items,
      items.map((i) => i.email),
    );
  }

  async setPhones(
    userId: string,
    items: { id?: string; phone: string; label: string; isPrimary: boolean; isPublic: boolean }[],
  ) {
    await this.setContacts(
      userId,
      "phone",
      items,
      items.map((i) => i.phone),
    );
  }

  async setSocials(
    userId: string,
    items: { id?: string; url: string; label: string; isPublic: boolean }[],
  ) {
    await this.prisma.$transaction(async (tx) => {
      const own = await tx.userSocial.findMany({ where: { userId } });
      this.assertIds(items, own);
      await tx.userSocial.deleteMany({
        where: { userId, id: { notIn: items.flatMap((i) => (i.id ? [i.id] : [])) } },
      });
      for (const { id, ...data } of items) {
        if (id) await tx.userSocial.update({ where: { id }, data });
        else await tx.userSocial.create({ data: { ...data, userId } });
      }
      await this.record(tx, userId, "profile.socials_updated", { count: items.length });
    });
  }

  /** Sets or clears the avatar: an image the user uploaded and nothing else uses. */
  async setAvatar(userId: string, archivoId: string | null) {
    const stale = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (archivoId) {
        const archivo = await tx.archivo.findUnique({ where: { id: archivoId } });
        if (
          !archivo ||
          archivo.uploadedById !== userId ||
          !archivo.contentType.startsWith(IMAGE_PREFIX) ||
          (await this.archivos.isUsed(tx, archivoId))
        ) {
          throw fail("avatar_invalid", "La imagen no es válida");
        }
      }
      if (user.avatarId === archivoId) return null;
      await tx.user.update({ where: { id: userId }, data: { avatarId: archivoId } });
      await this.record(tx, userId, "profile.avatar_set", { archivoId });
      return user.avatarId ? this.archivos.discard(tx, user.avatarId) : null;
    });
    await this.archivos.purge([stale]);
  }

  // ---------------------------------------------------------------- internals

  /** Emails and phones: one primary, no repeats, alumnos keep one of each. */
  private async setContacts(
    userId: string,
    kind: "email" | "phone",
    items: { id?: string; label: string; isPrimary: boolean; isPublic: boolean }[],
    values: string[],
  ) {
    if (new Set(values.map((v) => v.toLowerCase())).size !== values.length) {
      throw fail("contact_invalid", "Hay datos repetidos");
    }
    if (items.length > 0 && items.filter((i) => i.isPrimary).length !== 1) {
      throw fail("contact_invalid", "Debe haber exactamente uno principal");
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.findFirstOrThrow({ where: { id: userId, deletedAt: null } });
        if (user.type === "ALUMNO" && items.length === 0) {
          throw fail("contact_invalid", "Los alumnos necesitan al menos un dato de contacto");
        }
        const table = kind === "email" ? tx.userEmail : tx.userPhone;
        const own = await (table as typeof tx.userEmail).findMany({ where: { userId } });
        this.assertIds(items, own);
        const keep = items.flatMap((i) => (i.id ? [i.id] : []));
        await (table as typeof tx.userEmail).deleteMany({ where: { userId, id: { notIn: keep } } });
        // Clear the primary flag first so the "one primary" index never sees two.
        await (table as typeof tx.userEmail).updateMany({
          where: { userId },
          data: { isPrimary: false },
        });
        for (const [n, item] of items.entries()) {
          const { id, ...rest } = item;
          const data =
            kind === "email" ? { ...rest, email: values[n]! } : { ...rest, phone: values[n]! };
          if (id) await (table as typeof tx.userEmail).update({ where: { id }, data });
          else await (table as typeof tx.userEmail).create({ data: { ...data, userId } as never });
        }
        await this.record(tx, userId, `profile.${kind}s_updated`, { count: items.length });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw fail("email_taken", "Ese correo ya pertenece a otro usuario");
      }
      throw error;
    }
  }

  private assertIds(items: { id?: string }[], own: { id: string }[]) {
    const mine = new Set(own.map((o) => o.id));
    if (items.some((i) => i.id && !mine.has(i.id))) {
      throw fail("contact_invalid", "Un dato no pertenece a tu perfil");
    }
  }

  private async load(targetId: string, full: boolean, self: boolean): Promise<Profile> {
    const user = await this.prisma.user.findFirstOrThrow({
      where: { id: targetId, deletedAt: null },
      include: {
        account: true,
        alumno: true,
        avatar: true,
        emails: { orderBy: { createdAt: "asc" } },
        phones: { orderBy: { createdAt: "asc" } },
        socials: { orderBy: { createdAt: "asc" } },
      },
    });
    const visible = <T extends { isPublic: boolean }>(rows: T[]) =>
      full ? rows : rows.filter((r) => r.isPublic);
    return {
      userId: user.id,
      type: lower(user.type),
      name: user.name,
      lastName: user.lastName,
      secondLastName: user.secondLastName,
      numeroBoleta: user.alumno?.numeroBoleta ?? null,
      username: full ? (user.account?.username ?? null) : null,
      avatar: user.avatar && {
        id: user.avatar.id,
        filename: user.avatar.filename,
        size: user.avatar.size,
        contentType: user.avatar.contentType,
      },
      emails: visible(user.emails).map(({ id, email, label, isPrimary, isPublic }) => ({
        id,
        email,
        label,
        isPrimary,
        isPublic,
      })),
      phones: visible(user.phones).map(({ id, phone, label, isPrimary, isPublic }) => ({
        id,
        phone,
        label,
        isPrimary,
        isPublic,
      })),
      socials: visible(user.socials).map(({ id, url, label, isPublic }) => ({
        id,
        url,
        label,
        isPublic,
      })),
      isSelf: self,
      canEditName: self && user.type !== "ALUMNO",
    };
  }

  private record(
    tx: Prisma.TransactionClient,
    actorId: string,
    action: string,
    metadata: NonNullable<Parameters<AuditService["record"]>[1]["metadata"]>,
  ) {
    return this.audit.record(tx, {
      actorId,
      action,
      entityType: "user",
      entityId: actorId,
      metadata,
    });
  }
}

export { MAX_CONTACTS };
