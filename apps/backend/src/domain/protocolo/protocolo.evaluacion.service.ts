import { Injectable } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { ProtocoloError } from "./protocolo.errors.js";
import { fileInUse, PDF, lockProtocolo, ProtocoloService } from "./protocolo.service.js";
import { ProtocoloSinodalService } from "./protocolo.sinodal.service.js";

const fail = (code: ConstructorParameters<typeof ProtocoloError>[0], message: string) =>
  new ProtocoloError(code, message);

/**
 * The review itself:
 *  - each sinodal uploads one evaluation (verdict and PDF) per round; it is final;
 *  - with the three in, the protocolo waits for the dictamen;
 *  - personal uploads the dictamen; the verdicts fix the outcome (all approve, or rejected);
 *  - a first rejection goes to restructuring, a second cancels the protocolo and frees its students;
 *  - after changing something, the students send it to a second round with the same sinodales.
 */
@Injectable()
export class ProtocoloEvaluacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly protocolos: ProtocoloService,
    private readonly sinodales: ProtocoloSinodalService,
  ) {}

  async evaluate(actorId: string, id: string, archivoId: string, verdict: "approve" | "reject") {
    await this.protocolos.transact(async (tx) => {
      const p = await lockProtocolo(tx, id);
      const mine = await tx.sinodalSlot.findFirst({
        where: { protocoloId: id, sinodalId: actorId },
      });
      if (!mine) throw fail("not_found", "El protocolo no existe");
      const running =
        p.state === "IN_EVALUATION" || (p.state === "SINODAL_SELECTION" && mine.dueDate !== null);
      if (!running) throw fail("not_evaluating", "El protocolo no está en evaluación");
      if (
        await tx.sinodalEvaluacion.findUnique({
          where: {
            protocoloId_slot_round: { protocoloId: id, slot: mine.slot, round: p.round },
          },
        })
      ) {
        throw fail("already_evaluated", "Ya subiste tu evaluación de esta ronda");
      }
      await this.assertOwnFile(tx, actorId, archivoId);
      await tx.sinodalEvaluacion.create({
        data: {
          protocoloId: id,
          slot: mine.slot,
          round: p.round,
          sinodalId: actorId,
          verdict: verdict === "approve" ? "APPROVE" : "REJECT",
          archivoId,
        },
      });
      await this.protocolos.record(tx, actorId, "protocolo.evaluated", id, {
        slot: mine.slot,
        round: p.round,
        verdict,
      });
      this.protocolos.notify(tx, id, actorId, "evaluation_uploaded", { slot: mine.slot });
      const done = await tx.sinodalEvaluacion.count({
        where: { protocoloId: id, round: p.round },
      });
      if (done === 3) {
        await tx.protocolo.update({ where: { id }, data: { state: "AWAITING_DICTAMEN" } });
        await this.protocolos.event(
          tx,
          id,
          actorId,
          "evaluations_complete",
          p.state,
          "AWAITING_DICTAMEN",
        );
      }
    });
  }

  /** Personal uploads the record; the outcome follows the verdicts. */
  async dictamen(actorId: string, id: string, archivoId: string, reason: string | undefined) {
    await this.protocolos.transact(async (tx) => {
      const p = await lockProtocolo(tx, id);
      if (p.state !== "AWAITING_DICTAMEN") {
        throw fail("not_awaiting_dictamen", "El protocolo no espera dictamen");
      }
      const evaluations = await tx.sinodalEvaluacion.findMany({
        where: { protocoloId: id, round: p.round },
      });
      const approved =
        evaluations.length === 3 && evaluations.every((e) => e.verdict === "APPROVE");
      const text = reason?.trim() || null;
      if (!approved && !text) throw fail("reason_required", "El motivo es obligatorio al rechazar");
      await this.assertOwnFile(tx, actorId, archivoId);
      await tx.protocoloDictamen.create({
        data: {
          protocoloId: id,
          round: p.round,
          approved,
          reason: text,
          archivoId,
          uploadedById: actorId,
        },
      });
      const to = approved ? "AWAITING_START" : p.round === 1 ? "RESTRUCTURING" : "CANCELED";
      await tx.protocolo.update({
        where: { id },
        data: {
          state: to,
          ...(to === "RESTRUCTURING" && {
            baselineTitle: p.title,
            baselineDescription: p.description,
            baselineFormatoId: p.formatoId,
          }),
        },
      });
      if (to === "CANCELED") {
        await tx.protocoloMiembro.updateMany({
          where: { protocoloId: id, endedAt: null },
          data: { endedAt: new Date() },
        });
      }
      await this.protocolos.event(
        tx,
        id,
        actorId,
        approved ? "dictamen_approved" : "dictamen_rejected",
        "AWAITING_DICTAMEN",
        to,
        text,
      );
      await this.protocolos.record(tx, actorId, "protocolo.dictamen", id, {
        round: p.round,
        approved,
        to,
      });
    });
  }

  /** After a rejection: send the changed protocolo to the second round, same sinodales. */
  async resubmit(actorId: string, id: string) {
    await this.protocolos.transact(async (tx) => {
      const p = await lockProtocolo(tx, id);
      const member = await tx.protocoloMiembro.findUnique({
        where: { protocoloId_alumnoId: { protocoloId: id, alumnoId: actorId } },
      });
      if (!member) throw fail("not_found", "El protocolo no existe");
      if (p.state !== "RESTRUCTURING") {
        throw fail("not_restructuring", "El protocolo no está en reestructuración");
      }
      const changed =
        p.title !== p.baselineTitle ||
        p.description !== p.baselineDescription ||
        p.formatoId !== p.baselineFormatoId;
      if (!changed) throw fail("no_changes", "Cambia el nombre, la descripción o el formato");
      if (!p.description.trim() || !p.formatoId) throw fail("incomplete", "Faltan datos");
      await tx.protocolo.update({ where: { id }, data: { state: "IN_EVALUATION", round: 2 } });
      await this.sinodales.startClocks(tx, id);
      await this.protocolos.event(
        tx,
        id,
        actorId,
        "restructured",
        "RESTRUCTURING",
        "IN_EVALUATION",
      );
      await this.protocolos.record(tx, actorId, "protocolo.restructured", id, {});
    });
  }

  /** A PDF the actor uploaded and nothing else uses. */
  private async assertOwnFile(tx: Prisma.TransactionClient, actorId: string, archivoId: string) {
    const archivo = await tx.archivo.findUnique({ where: { id: archivoId } });
    if (
      !archivo ||
      archivo.uploadedById !== actorId ||
      archivo.contentType !== PDF ||
      (await fileInUse(tx, archivoId))
    ) {
      throw fail("archivo_invalid", "El archivo no es válido");
    }
  }
}
