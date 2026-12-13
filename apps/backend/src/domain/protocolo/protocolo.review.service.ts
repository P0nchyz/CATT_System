import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { IdentityService, InvitationService, type IssuedInvitation } from "../identity/index.js";
import { PropuestaService } from "../propuesta/index.js";
import { lockProtocolo, ProtocoloService } from "./protocolo.service.js";
import { ProtocoloError } from "./protocolo.errors.js";

const fail = (code: ConstructorParameters<typeof ProtocoloError>[0], message: string) =>
  new ProtocoloError(code, message);

/**
 * The format check, done by personal_CATT on a submitted protocolo:
 *  - approve each externo request (creates the user, hands over an invitation link);
 *  - approve the protocolo with its public ID, or reject it back to the draft with a reason.
 * There is no separate rejection of a request: personal rejects the protocolo instead.
 */
@Injectable()
export class ProtocoloReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly protocolos: ProtocoloService,
    private readonly identity: IdentityService,
    private readonly invitations: InvitationService,
    private readonly propuestas: PropuestaService,
  ) {}

  /** Approves the request in `position`. The returned link is shown once. */
  async approveExterno(actorId: string, id: string, position: number): Promise<IssuedInvitation> {
    const userId = await this.protocolos
      .transact(async (tx) => {
        await this.lockInCheck(tx, id);
        const director = await tx.protocoloDirector.findUnique({
          where: { protocoloId_position: { protocoloId: id, position } },
          include: { solicitud: true },
        });
        const r = director?.solicitud;
        if (!r) throw fail("request_not_found", "No hay una solicitud de director externo ahí");
        await this.protocolos.assertSolicitudFree(tx, {
          type: "solicitud",
          name: r.name,
          lastName: r.lastName,
          email: r.email,
          phone: r.phone,
          cedula: r.cedula,
          cvArchivoId: r.cvId,
          cedulaArchivoId: r.cedulaFileId,
        });
        // The files move from the request to the new externo.
        await tx.solicitudDirectorExterno.delete({
          where: { protocoloId_position: { protocoloId: id, position } },
        });
        const user = await this.identity.createDirectorExternoIn(tx, actorId, {
          ...r,
          secondLastName: r.secondLastName,
        });
        await tx.protocoloDirector.update({
          where: { protocoloId_position: { protocoloId: id, position } },
          data: { externoId: user.id },
        });
        await this.protocolos.event(tx, id, actorId, "externo_approved");
        await this.protocolos.record(tx, actorId, "protocolo.externo_approved", id, {
          externoId: user.id,
          cedula: r.cedula,
        });
        return user.id;
      })
      .catch(rethrowClash);
    return this.invitations.issue(actorId, userId, "INVITE");
  }

  async approveFormat(actorId: string, id: string, publicId: string) {
    let closed: string[] = [];
    await this.protocolos
      .transact(async (tx) => {
        const check = await this.lockInCheck(tx, id);
        if ((await tx.solicitudDirectorExterno.count({ where: { protocoloId: id } })) > 0) {
          throw fail("requests_pending", "Aprueba primero a los directores externos solicitados");
        }
        if (await tx.protocolo.findUnique({ where: { publicId } })) {
          throw fail("public_id_taken", "Ese identificador ya está en uso");
        }
        await tx.protocolo.update({
          where: { id },
          data: { state: "ACADEMY_APPROVED", publicId },
        });
        await this.protocolos.event(
          tx,
          id,
          actorId,
          "format_approved",
          "FORMAT_CHECK",
          "ACADEMY_APPROVED",
        );
        await this.protocolos.record(tx, actorId, "protocolo.format_approved", id, { publicId });
        // With its public id the proposal this draft implements is closed.
        if (check.propuestaId) {
          closed = await this.propuestas.closeImplemented(tx, check.propuestaId, actorId);
        }
      })
      .catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          throw fail("public_id_taken", "Ese identificador ya está en uso");
        }
        throw error;
      });
    await this.propuestas.announceClosed(closed);
  }

  /** Back to the draft: members and directores stay, and the request data is editable again. */
  async rejectFormat(actorId: string, id: string, reason: string) {
    await this.protocolos.transact(async (tx) => {
      await this.lockInCheck(tx, id);
      await tx.protocolo.update({
        where: { id },
        data: { state: "DRAFT", periodoId: null, submittedAt: null },
      });
      await this.protocolos.event(
        tx,
        id,
        actorId,
        "format_rejected",
        "FORMAT_CHECK",
        "DRAFT",
        reason,
      );
      await this.protocolos.record(tx, actorId, "protocolo.format_rejected", id, { reason });
    });
  }

  private async lockInCheck(tx: Prisma.TransactionClient, id: string) {
    const p = await lockProtocolo(tx, id);
    if (p.state !== "FORMAT_CHECK") {
      throw fail("not_format_check", "El protocolo no está en revisión de formato");
    }
    return p;
  }
}

/** A concurrent approval can beat the pre-checks to the unique cédula or email. */
function rethrowClash(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    const target = JSON.stringify(error.meta ?? "");
    if (target.includes("email")) throw fail("email_taken", "Ese correo ya pertenece a un usuario");
    throw fail("cedula_registered", "Esa cédula ya está registrada");
  }
  throw error;
}
