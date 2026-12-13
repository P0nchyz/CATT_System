import { Injectable } from "@nestjs/common";
import {
  fullName,
  passwordSchema,
  personNameFieldsSchema,
  reapplyAlumnoSchema,
  registerAlumnoSchema,
  usernameSchema,
  type ReapplyAlumnoInput,
  type RegisterAlumnoInput,
} from "@CATT_System/contracts";
import { z } from "zod";
import { Prisma, type AccountStatus, type UserType } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuditService } from "../../shared/audit/index.js";
import { DomainEvents } from "../../shared/events/index.js";
import { NotificationRegistry, staffIds } from "../notification/index.js";
import { canTransition, isReleasable } from "./account-status.js";
import { IdentityError } from "./identity.errors.js";
import { PasswordService } from "./password.service.js";

/** Who performs an action: a user id, or e.g. `cli:<os user>`. Recorded in the audit log. */
export type Actor = string;

const personalCattSchema = personNameFieldsSchema.extend({
  username: usernameSchema,
  password: passwordSchema,
});
export type CreatePersonalCattInput = z.input<typeof personalCattSchema>;

const profesorSchema = personNameFieldsSchema;
export type CreateProfesorInput = z.input<typeof profesorSchema>;

/**
 * The single place that enforces identity invariants (no database triggers):
 *  - `User.type` is set at creation and never changes;
 *  - each type has exactly its profile row (ALUMNO -> Alumno, PROFESOR -> Profesor,
 *    DIRECTOR_EXTERNO -> DirectorExterno, PERSONAL_CATT -> none);
 *  - alumno username == numeroBoleta; other usernames start with a letter;
 *  - account status only moves along the allowed transitions;
 *  - every change is audited in the same transaction.
 * Used by both the HTTP API and the CLI.
 */
@Injectable()
export class IdentityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly passwords: PasswordService,
    private readonly events: DomainEvents,
    notifications: NotificationRegistry,
  ) {
    // A new student waits for review: personal is told.
    notifications.register({
      event: "alumno.registered",
      category: "identidad",
      recipients: () => staffIds(this.prisma),
      render: async (e) => {
        const u = await this.prisma.user.findUnique({
          where: { id: String(e.data.userId) },
          select: { name: true, lastName: true, secondLastName: true },
        });
        return {
          title: "Hay una solicitud de registro por revisar",
          body: u ? fullName(u) : "Un alumno",
          url: "/admin/registrations",
          data: { userId: e.data.userId },
        };
      },
    });
  }

  /** Admin accounts. Only the CLI calls this. Created ACTIVE. */
  async createPersonalCatt(actor: Actor, raw: CreatePersonalCattInput) {
    const input = parse(personalCattSchema, raw);
    this.passwords.assertAllowed(input.password, {
      username: input.username,
      names: names(input),
    });
    const passwordHash = await this.passwords.hash(input.password);

    return this.write(async (tx) => {
      const user = await tx.user.create({
        data: {
          ...nameData(input),
          type: "PERSONAL_CATT",
          account: {
            create: {
              username: input.username,
              status: "ACTIVE",
              credential: { create: { passwordHash } },
            },
          },
        },
        include: { account: true },
      });
      await this.audit.record(tx, {
        actorId: actor,
        action: "user.created",
        entityType: "user",
        entityId: user.id,
        metadata: { type: "PERSONAL_CATT", username: input.username },
      });
      return user;
    });
  }

  /**
   * A profesor starts without an account: they get one by accepting an invitation
   * (which chooses username and password).
   */
  async createProfesor(actor: Actor, raw: CreateProfesorInput) {
    const input = parse(profesorSchema, raw);
    return this.write(async (tx) => {
      const user = await tx.user.create({
        data: {
          ...nameData(input),
          type: "PROFESOR",
          profesor: { create: {} },
        },
      });
      await this.audit.record(tx, {
        actorId: actor,
        action: "user.created",
        entityType: "user",
        entityId: user.id,
        metadata: { type: "PROFESOR" },
      });
      return user;
    });
  }

  /**
   * A director_externo without an account, inside the caller's transaction (the protocolo
   * review approves a request and links the director atomically). Like a profesor they get
   * an account by accepting an invitation. Contact data is copied into the user's primary rows.
   */
  async createDirectorExternoIn(
    tx: Prisma.TransactionClient,
    actor: Actor,
    input: {
      name: string;
      lastName: string;
      secondLastName?: string | null;
      email: string;
      phone: string;
      cedula: string;
      cvId: string;
      cedulaFileId: string;
    },
  ) {
    const user = await tx.user.create({
      data: {
        name: input.name,
        lastName: input.lastName,
        secondLastName: input.secondLastName ?? null,
        type: "DIRECTOR_EXTERNO",
        directorExterno: {
          create: { cedula: input.cedula, cvId: input.cvId, cedulaFileId: input.cedulaFileId },
        },
        emails: { create: { email: input.email, isPrimary: true, label: "Principal" } },
        phones: { create: { phone: input.phone, isPrimary: true, label: "Principal" } },
      },
    });
    await this.audit.record(tx, {
      actorId: actor,
      action: "user.created",
      entityType: "user",
      entityId: user.id,
      metadata: { type: "DIRECTOR_EXTERNO" },
    });
    return user;
  }

  /** Public self-registration. Pending until a personal_CATT reviews it. */
  async registerAlumno(raw: RegisterAlumnoInput) {
    const input = parse(registerAlumnoSchema, raw);
    this.passwords.assertAllowed(input.password, {
      username: input.numeroBoleta,
      names: names(input),
    });
    const passwordHash = await this.passwords.hash(input.password);

    const user = await this.write(async (tx) => {
      const user = await tx.user.create({
        data: {
          ...nameData(input),
          type: "ALUMNO",
          alumno: { create: { numeroBoleta: input.numeroBoleta } },
          emails: { create: { email: input.email, isPrimary: true, label: "Principal" } },
          phones: { create: { phone: input.phone, isPrimary: true, label: "Principal" } },
          account: {
            create: {
              username: input.numeroBoleta,
              status: "PENDING_REVIEW",
              credential: { create: { passwordHash } },
            },
          },
        },
        include: { account: true },
      });
      await this.audit.record(tx, {
        actorId: user.id,
        action: "alumno.registered",
        entityType: "user",
        entityId: user.id,
        metadata: { numeroBoleta: input.numeroBoleta },
      });
      return user;
    });
    this.events.emit({
      type: "data.changed",
      recipients: await staffIds(this.prisma),
      data: { topics: ["admin:users"] },
    });
    this.events.emit({
      type: "alumno.registered",
      recipients: [],
      actorId: user.id,
      data: { userId: user.id },
    });
    return user;
  }

  approveAlumno(actor: Actor, userId: string) {
    return this.review(actor, userId, "ACTIVE", "alumno.approved");
  }

  denyAlumno(actor: Actor, userId: string, reason?: string) {
    return this.review(actor, userId, "DENIED", "alumno.denied", reason?.trim() || undefined);
  }

  /** A denied applicant fixes their data (optional) and asks again. */
  reapplyAlumno(userId: string, raw: ReapplyAlumnoInput = {}) {
    const fixes = parse(reapplyAlumnoSchema, raw);
    return this.transition(userId, userId, "PENDING_REVIEW", "alumno.reapplied", {
      requireType: "ALUMNO",
      clearReview: true,
      before: async (tx) => {
        const { email, phone, ...person } = fixes;
        const data = Object.fromEntries(Object.entries(person).filter(([, v]) => v !== undefined));
        if (Object.keys(data).length > 0) await tx.user.update({ where: { id: userId }, data });
        if (email) {
          await tx.userEmail.updateMany({ where: { userId, isPrimary: true }, data: { email } });
        }
        if (phone) {
          await tx.userPhone.updateMany({ where: { userId, isPrimary: true }, data: { phone } });
        }
      },
    });
  }

  /**
   * Hard-deletes an account that was never approved, freeing its boleta (e.g. someone
   * registered a boleta that is not theirs). Approved accounts can only be disabled.
   */
  async releaseAlumno(actor: Actor, userId: string) {
    await this.write(async (tx) => {
      const { user, account } = await this.loadAlumno(tx, userId);
      if (!isReleasable(account.status)) {
        throw new IdentityError(
          "invalid_transition",
          "Solo se pueden liberar registros no aprobados",
        );
      }
      await tx.user.delete({ where: { id: user.id } });
      await this.audit.record(tx, {
        actorId: actor,
        action: "alumno.released",
        entityType: "user",
        entityId: user.id,
        metadata: { numeroBoleta: account.username, previousStatus: account.status },
      });
    });
  }

  /** Also ends every session of the user. */
  disable(actor: Actor, userId: string) {
    return this.transition(actor, userId, "DISABLED", "account.disabled");
  }

  /**
   * Personal enables or disables the account of a profesor or an alumno (disabling ends their
   * sessions). Their duties stay as they are: the caller shows them first.
   */
  async setAccountState(actor: Actor, userId: string, status: "ACTIVE" | "DISABLED") {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { type: true },
    });
    if (!user) throw new IdentityError("not_found", "Cuenta no encontrada");
    if (user.type !== "PROFESOR" && user.type !== "ALUMNO") {
      throw new IdentityError("wrong_user_type", "Operación no válida para este tipo de usuario");
    }
    if (actor === userId)
      throw new IdentityError("invalid_transition", "No puedes cambiar tu cuenta");
    return status === "DISABLED" ? this.disable(actor, userId) : this.enable(actor, userId);
  }

  enable(actor: Actor, userId: string) {
    return this.transition(actor, userId, "ACTIVE", "account.enabled");
  }

  /** Sets a new password directly (CLI recovery path). Ends all sessions and clears the lockout. */
  async resetPersonalCattPassword(actor: Actor, userId: string, password: string) {
    const account = await this.findPersonalCatt(userId);
    this.passwords.assertAllowed(password, {
      username: account.username,
      names: names(account.user),
    });
    const passwordHash = await this.passwords.hash(password);

    await this.write(async (tx) => {
      await tx.credential.update({
        where: { accountId: account.id },
        data: { passwordHash, passwordChangedAt: new Date(), mustChangePassword: false },
      });
      await this.revokeSessions(tx, userId);
      await this.clearLockout(tx, account.username);
      await this.audit.record(tx, {
        actorId: actor,
        action: "password.reset",
        entityType: "user",
        entityId: userId,
      });
    });
  }

  /** Clears the failed-login counters of a username, so the user can try again right away. */
  async unlock(actor: Actor, userId: string) {
    const account = await this.prisma.account.findFirst({
      where: { userId, deletedAt: null },
      select: { username: true },
    });
    if (!account) throw new IdentityError("not_found", "Cuenta no encontrada");
    await this.write(async (tx) => {
      await this.clearLockout(tx, account.username);
      await this.audit.record(tx, {
        actorId: actor,
        action: "account.unlocked",
        entityType: "user",
        entityId: userId,
      });
    });
  }

  /** personal_CATT accounts, for the CLI. */
  listPersonalCatt() {
    return this.prisma.account.findMany({
      where: { user: { type: "PERSONAL_CATT", deletedAt: null }, deletedAt: null },
      orderBy: { createdAt: "asc" },
      select: {
        username: true,
        status: true,
        createdAt: true,
        userId: true,
        user: { select: { name: true, lastName: true, secondLastName: true } },
      },
    });
  }

  /** Looks a personal_CATT up by username (case-insensitive). */
  async findPersonalCattByUsername(username: string) {
    const account = await this.prisma.account.findFirst({
      where: { username, deletedAt: null, user: { type: "PERSONAL_CATT", deletedAt: null } },
      select: { userId: true, username: true, status: true },
    });
    if (!account)
      throw new IdentityError("not_found", "No existe un personal_CATT con ese usuario");
    return account;
  }

  countActivePersonalCatt() {
    return this.prisma.account.count({
      where: {
        status: "ACTIVE",
        deletedAt: null,
        user: { type: "PERSONAL_CATT", deletedAt: null },
      },
    });
  }

  /**
   * Alumno applications for review, oldest first, one page at a time. `after` is the
   * `nextCursor` of the previous page (account ids are time-ordered).
   */
  async listApplications(opts: {
    status: Extract<AccountStatus, "PENDING_REVIEW" | "DENIED">;
    limit: number;
    after?: string;
  }) {
    const rows = await this.prisma.account.findMany({
      where: {
        status: opts.status,
        deletedAt: null,
        user: { type: "ALUMNO", deletedAt: null },
        ...(opts.after && { id: { gt: opts.after } }),
      },
      orderBy: { id: "asc" },
      take: opts.limit + 1,
      include: {
        user: {
          include: {
            alumno: true,
            emails: { where: { isPrimary: true }, take: 1 },
            phones: { where: { isPrimary: true }, take: 1 },
          },
        },
      },
    });
    const page = rows.slice(0, opts.limit);
    return {
      items: page.map((a) => ({
        userId: a.userId,
        numeroBoleta: a.username,
        name: a.user.name,
        lastName: a.user.lastName,
        secondLastName: a.user.secondLastName,
        email: a.user.emails[0]?.email ?? null,
        phone: a.user.phones[0]?.phone ?? null,
        status: a.status as "PENDING_REVIEW" | "DENIED",
        denialReason: a.denialReason,
        submittedAt: a.createdAt,
        reviewedAt: a.reviewedAt,
      })),
      nextCursor: rows.length > opts.limit ? page[page.length - 1]!.id : null,
    };
  }

  /** Profesores, oldest first. Without an account they are "invited" (link pending). */
  async listProfesores(opts: { limit: number; after?: string }) {
    const rows = await this.prisma.user.findMany({
      where: { type: "PROFESOR", deletedAt: null, ...(opts.after && { id: { gt: opts.after } }) },
      orderBy: { id: "asc" },
      take: opts.limit + 1,
      include: {
        account: true,
        profesor: { include: { membresias: { include: { academia: true } } } },
      },
    });
    const page = rows.slice(0, opts.limit);
    return {
      items: page.map((u) => ({
        userId: u.id,
        name: u.name,
        lastName: u.lastName,
        secondLastName: u.secondLastName,
        academias: (u.profesor?.membresias ?? []).map((m) => m.academia.nombre).sort(),
        status: profesorStatus(u.account),
        username: u.account?.username ?? null,
      })),
      nextCursor: rows.length > opts.limit ? page[page.length - 1]!.id : null,
    };
  }

  /** Every profesor, for pickers. Name and account state only. */
  async listProfesorDirectory() {
    const rows = await this.prisma.user.findMany({
      where: { type: "PROFESOR", deletedAt: null },
      orderBy: [{ lastName: "asc" }, { secondLastName: "asc" }, { name: "asc" }, { id: "asc" }],
      include: { account: { select: { status: true } } },
    });
    return rows.map((u) => ({
      userId: u.id,
      name: u.name,
      lastName: u.lastName,
      secondLastName: u.secondLastName,
      status: profesorStatus(u.account),
    }));
  }

  // --- internals -----------------------------------------------------------

  private review(
    actor: Actor,
    userId: string,
    to: Extract<AccountStatus, "ACTIVE" | "DENIED">,
    action: string,
    denialReason?: string,
  ) {
    return this.transition(actor, userId, to, action, {
      requireType: "ALUMNO",
      review: { by: actor, denialReason },
    });
  }

  private transition(
    actor: Actor,
    userId: string,
    to: AccountStatus,
    action: string,
    opts: {
      requireType?: UserType;
      review?: { by: Actor; denialReason?: string };
      clearReview?: boolean;
      /** Extra writes in the same transaction, after the checks and before the status moves. */
      before?: (tx: Prisma.TransactionClient) => Promise<void>;
    } = {},
  ) {
    return this.moved(this.change(actor, userId, to, action, opts));
  }

  /** Personal's lists of accounts reload when an account changes state. */
  private async moved<T>(change: Promise<T>): Promise<T> {
    const result = await change;
    try {
      this.events.emit({
        type: "data.changed",
        recipients: await staffIds(this.prisma),
        data: { topics: ["admin:users"] },
      });
    } catch {
      // A list that does not refresh is not worth failing the request.
    }
    return result;
  }

  private change(
    actor: Actor,
    userId: string,
    to: AccountStatus,
    action: string,
    opts: {
      requireType?: UserType;
      review?: { by: Actor; denialReason?: string };
      clearReview?: boolean;
      before?: (tx: Prisma.TransactionClient) => Promise<void>;
    },
  ) {
    return this.write(async (tx) => {
      const account = await tx.account.findFirst({
        where: { userId, deletedAt: null },
        include: { user: { select: { type: true, deletedAt: true } } },
      });
      if (!account || account.user.deletedAt)
        throw new IdentityError("not_found", "Cuenta no encontrada");
      if (opts.requireType && account.user.type !== opts.requireType) {
        throw new IdentityError("wrong_user_type", "Operación no válida para este tipo de usuario");
      }
      if (!canTransition(account.status, to)) {
        throw new IdentityError(
          "invalid_transition",
          `No se puede pasar de ${account.status} a ${to}`,
        );
      }

      if (to === "DISABLED") await this.revokeSessions(tx, userId);
      await opts.before?.(tx);
      const reviewerId = opts.review && isUuid(opts.review.by) ? opts.review.by : null;
      // Conditional on the status we read, so two concurrent reviews can't both win.
      const moved = await tx.account.updateMany({
        where: { id: account.id, status: account.status },
        data: {
          status: to,
          ...(opts.review && {
            reviewedAt: new Date(),
            reviewedById: reviewerId,
            denialReason: to === "DENIED" ? (opts.review.denialReason ?? null) : null,
          }),
          ...(opts.clearReview && { reviewedAt: null, reviewedById: null, denialReason: null }),
        },
      });
      if (moved.count !== 1) {
        throw new IdentityError(
          "invalid_transition",
          "La cuenta cambió de estado, intenta de nuevo",
        );
      }
      await this.audit.record(tx, {
        actorId: actor,
        action,
        entityType: "user",
        entityId: userId,
        metadata: {
          from: account.status,
          to,
          ...(opts.review?.denialReason && { reason: opts.review.denialReason }),
        },
      });
      return { ...account, status: to };
    });
  }

  private async findPersonalCatt(userId: string) {
    const account = await this.prisma.account.findFirst({
      where: { userId, deletedAt: null },
      include: { user: true },
    });
    if (!account || account.user.deletedAt)
      throw new IdentityError("not_found", "Cuenta no encontrada");
    if (account.user.type !== "PERSONAL_CATT") {
      throw new IdentityError("wrong_user_type", "Solo aplica a cuentas personal_CATT");
    }
    return account;
  }

  /**
   * The session stores the logged-in user id as `userId`. The literal (not a bind
   * parameter) must match the expression of the IDX_session_user_id index.
   */
  private revokeSessions(tx: Prisma.TransactionClient, userId: string) {
    return tx.$executeRaw`DELETE FROM "session" WHERE "sess" ->> 'userId' = ${userId}`;
  }

  private clearLockout(tx: Prisma.TransactionClient, username: string) {
    return tx.loginThrottle.deleteMany({
      where: { subjectType: "USERNAME", subject: username.toLowerCase() },
    });
  }

  private async loadAlumno(tx: Prisma.TransactionClient, userId: string) {
    const user = await tx.user.findUnique({
      where: { id: userId },
      include: { account: true, alumno: true },
    });
    if (!user?.account || user.deletedAt)
      throw new IdentityError("not_found", "Registro no encontrado");
    if (user.type !== "ALUMNO") {
      throw new IdentityError("wrong_user_type", "Operación no válida para este tipo de usuario");
    }
    return { user, account: user.account };
  }

  /** Runs a transaction and turns unique-constraint violations into domain errors. */
  private async write<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(fn);
    } catch (err) {
      throw mapUniqueViolation(err) ?? err;
    }
  }
}

// --- helpers ---------------------------------------------------------------

const UUID = z.uuid();
const isUuid = (v: string) => UUID.safeParse(v).success;

function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new IdentityError("invalid_input", z.prettifyError(result.error));
  }
  return result.data;
}

/** `invited` = no account yet (link pending). */
export const profesorStatus = (account: { status: AccountStatus } | null) =>
  !account
    ? ("invited" as const)
    : account.status === "DISABLED"
      ? ("disabled" as const)
      : ("active" as const);

const names = (p: { name: string; lastName: string; secondLastName?: string | null }) =>
  [p.name, p.lastName, p.secondLastName].filter((v): v is string => !!v);

const nameData = (p: { name: string; lastName: string; secondLastName?: string }) => ({
  name: p.name,
  lastName: p.lastName,
  secondLastName: p.secondLastName ?? null,
});

/** P2002 -> a domain error, by looking at which constraint failed. */
function mapUniqueViolation(err: unknown): IdentityError | undefined {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") return;
  const where = JSON.stringify(err.meta ?? {}) + err.message;
  if (/accounts_username|username/.test(where)) {
    return new IdentityError("username_taken", "El nombre de usuario ya está en uso");
  }
  if (/numero_boleta|numeroBoleta/.test(where)) {
    return new IdentityError("boleta_taken", "La boleta ya está registrada");
  }
  if (/user_emails_email|email/.test(where)) {
    return new IdentityError("email_taken", "El correo ya está registrado");
  }
  return;
}
