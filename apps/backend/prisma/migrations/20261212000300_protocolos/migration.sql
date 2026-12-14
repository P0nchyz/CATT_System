-- CreateEnum
CREATE TYPE "protocolo_state" AS ENUM ('DRAFT', 'FORMAT_CHECK', 'ACADEMY_APPROVED', 'SINODAL_SELECTION', 'IN_EVALUATION', 'AWAITING_DICTAMEN', 'RESTRUCTURING', 'AWAITING_START', 'CANCELED');

-- CreateTable
CREATE TABLE "protocolos" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "state" "protocolo_state" NOT NULL DEFAULT 'DRAFT',
    "round" INTEGER NOT NULL DEFAULT 1,
    "public_id" TEXT,
    "periodo_id" UUID,
    "formato_id" UUID,
    "author_id" UUID NOT NULL,
    "submitted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "protocolos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "protocolo_miembros" (
    "protocolo_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(6),

    CONSTRAINT "protocolo_miembros_pkey" PRIMARY KEY ("protocolo_id","alumno_id")
);

-- CreateTable
CREATE TABLE "protocolo_invitaciones" (
    "protocolo_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    "invited_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "protocolo_invitaciones_pkey" PRIMARY KEY ("protocolo_id","alumno_id")
);

-- CreateTable
CREATE TABLE "protocolo_directores" (
    "protocolo_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "profesor_id" UUID,
    "externo_id" UUID,

    CONSTRAINT "protocolo_directores_pkey" PRIMARY KEY ("protocolo_id","position")
);

-- CreateTable
CREATE TABLE "protocolo_eventos" (
    "id" UUID NOT NULL,
    "protocolo_id" UUID NOT NULL,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "from_state" "protocolo_state",
    "to_state" "protocolo_state",
    "reason" TEXT,

    CONSTRAINT "protocolo_eventos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "protocolos_public_id_key" ON "protocolos"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "protocolos_formato_id_key" ON "protocolos"("formato_id");

-- CreateIndex
CREATE INDEX "protocolos_state_idx" ON "protocolos"("state");

-- CreateIndex
CREATE INDEX "protocolos_periodo_id_idx" ON "protocolos"("periodo_id");

-- CreateIndex
CREATE INDEX "protocolo_miembros_alumno_id_idx" ON "protocolo_miembros"("alumno_id");

-- CreateIndex
CREATE INDEX "protocolo_invitaciones_alumno_id_idx" ON "protocolo_invitaciones"("alumno_id");

-- CreateIndex
CREATE INDEX "protocolo_directores_profesor_id_idx" ON "protocolo_directores"("profesor_id");

-- CreateIndex
CREATE INDEX "protocolo_directores_externo_id_idx" ON "protocolo_directores"("externo_id");

-- CreateIndex
CREATE UNIQUE INDEX "protocolo_directores_protocolo_id_profesor_id_key" ON "protocolo_directores"("protocolo_id", "profesor_id");

-- CreateIndex
CREATE UNIQUE INDEX "protocolo_directores_protocolo_id_externo_id_key" ON "protocolo_directores"("protocolo_id", "externo_id");

-- CreateIndex
CREATE INDEX "protocolo_eventos_protocolo_id_at_idx" ON "protocolo_eventos"("protocolo_id", "at");

-- AddForeignKey
ALTER TABLE "protocolos" ADD CONSTRAINT "protocolos_periodo_id_fkey" FOREIGN KEY ("periodo_id") REFERENCES "periodos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "protocolos" ADD CONSTRAINT "protocolos_formato_id_fkey" FOREIGN KEY ("formato_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "protocolo_miembros" ADD CONSTRAINT "protocolo_miembros_protocolo_id_fkey" FOREIGN KEY ("protocolo_id") REFERENCES "protocolos"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "protocolo_miembros" ADD CONSTRAINT "protocolo_miembros_alumno_id_fkey" FOREIGN KEY ("alumno_id") REFERENCES "alumnos"("user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "protocolo_invitaciones" ADD CONSTRAINT "protocolo_invitaciones_protocolo_id_fkey" FOREIGN KEY ("protocolo_id") REFERENCES "protocolos"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "protocolo_invitaciones" ADD CONSTRAINT "protocolo_invitaciones_alumno_id_fkey" FOREIGN KEY ("alumno_id") REFERENCES "alumnos"("user_id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "protocolo_directores" ADD CONSTRAINT "protocolo_directores_protocolo_id_fkey" FOREIGN KEY ("protocolo_id") REFERENCES "protocolos"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "protocolo_directores" ADD CONSTRAINT "protocolo_directores_profesor_id_fkey" FOREIGN KEY ("profesor_id") REFERENCES "profesores"("user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "protocolo_directores" ADD CONSTRAINT "protocolo_directores_externo_id_fkey" FOREIGN KEY ("externo_id") REFERENCES "directores_externos"("user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "protocolo_eventos" ADD CONSTRAINT "protocolo_eventos_protocolo_id_fkey" FOREIGN KEY ("protocolo_id") REFERENCES "protocolos"("id") ON DELETE CASCADE ON UPDATE RESTRICT;


-- CUSTOM SQL (not generated by Prisma). Keep every statement of this block if the migrations are squashed.
-- Partial unique index: a student is in at most one protocolo at a time (members who left have ended_at set).
-- Checks: a director position is 1 or 2 (the *_one_person_check is replaced in 20261212000400_externo_requests);
-- a protocolo's review round is 1 or 2.
CREATE UNIQUE INDEX "protocolo_miembros_one_active_per_alumno"
    ON "protocolo_miembros"("alumno_id") WHERE "ended_at" IS NULL;

ALTER TABLE "protocolo_directores"
    ADD CONSTRAINT "protocolo_directores_position_check" CHECK ("position" IN (1, 2)),
    ADD CONSTRAINT "protocolo_directores_one_person_check"
        CHECK (("profesor_id" IS NULL) <> ("externo_id" IS NULL));

ALTER TABLE "protocolos" ADD CONSTRAINT "protocolos_round_check" CHECK ("round" IN (1, 2));
