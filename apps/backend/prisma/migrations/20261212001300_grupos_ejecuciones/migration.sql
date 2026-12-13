-- CreateEnum
CREATE TYPE "tt_stage" AS ENUM ('TT_I', 'TT_II', 'TT_R');
-- CreateEnum
CREATE TYPE "grupo_state" AS ENUM ('DRAFT', 'PUBLISHED');
-- CreateEnum
CREATE TYPE "ejecucion_state" AS ENUM ('ASSIGNED', 'IN_PROGRESS', 'FINALIZED');
-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.
ALTER TYPE "protocolo_state" ADD VALUE 'GROUP_ASSIGNED';
ALTER TYPE "protocolo_state" ADD VALUE 'TT_I';
ALTER TYPE "protocolo_state" ADD VALUE 'TT_II';
ALTER TYPE "protocolo_state" ADD VALUE 'TT_R';
ALTER TYPE "protocolo_state" ADD VALUE 'CLOSED';
-- CreateTable
CREATE TABLE "grupos" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "stage" "tt_stage" NOT NULL,
    "periodo_id" UUID NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "titular_id" UUID NOT NULL,
    "state" "grupo_state" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "grupos_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "ejecuciones" (
    "id" UUID NOT NULL,
    "grupo_id" UUID NOT NULL,
    "protocolo_id" UUID NOT NULL,
    "stage" "tt_stage" NOT NULL,
    "seguimiento_id" UUID NOT NULL,
    "state" "ejecucion_state" NOT NULL DEFAULT 'ASSIGNED',
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(6),
    "finalized_at" TIMESTAMPTZ(6),
    CONSTRAINT "ejecuciones_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "intentos" (
    "ejecucion_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    "final_grade" INTEGER,
    "passed" BOOLEAN,
    CONSTRAINT "intentos_pkey" PRIMARY KEY ("ejecucion_id","alumno_id")
);
-- CreateIndex
CREATE INDEX "grupos_periodo_id_idx" ON "grupos"("periodo_id");
-- CreateIndex
CREATE INDEX "grupos_titular_id_idx" ON "grupos"("titular_id");
-- CreateIndex
CREATE INDEX "ejecuciones_grupo_id_idx" ON "ejecuciones"("grupo_id");
-- CreateIndex
CREATE INDEX "ejecuciones_seguimiento_id_idx" ON "ejecuciones"("seguimiento_id");
-- CreateIndex
CREATE UNIQUE INDEX "ejecuciones_protocolo_id_stage_key" ON "ejecuciones"("protocolo_id", "stage");
-- CreateIndex
CREATE INDEX "intentos_alumno_id_idx" ON "intentos"("alumno_id");
-- AddForeignKey
ALTER TABLE "grupos" ADD CONSTRAINT "grupos_periodo_id_fkey" FOREIGN KEY ("periodo_id") REFERENCES "periodos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "grupos" ADD CONSTRAINT "grupos_titular_id_fkey" FOREIGN KEY ("titular_id") REFERENCES "profesores"("user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "ejecuciones" ADD CONSTRAINT "ejecuciones_grupo_id_fkey" FOREIGN KEY ("grupo_id") REFERENCES "grupos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "ejecuciones" ADD CONSTRAINT "ejecuciones_protocolo_id_fkey" FOREIGN KEY ("protocolo_id") REFERENCES "protocolos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "ejecuciones" ADD CONSTRAINT "ejecuciones_seguimiento_id_fkey" FOREIGN KEY ("seguimiento_id") REFERENCES "profesores"("user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "intentos" ADD CONSTRAINT "intentos_ejecucion_id_fkey" FOREIGN KEY ("ejecucion_id") REFERENCES "ejecuciones"("id") ON DELETE CASCADE ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "intentos" ADD CONSTRAINT "intentos_alumno_id_fkey" FOREIGN KEY ("alumno_id") REFERENCES "alumnos"("user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- A group's code is unique ignoring case; its dates are a valid range.
CREATE UNIQUE INDEX "grupos_code_lower_key" ON "grupos" (lower("code"));
ALTER TABLE "grupos" ADD CONSTRAINT "grupos_dates_check" CHECK ("ends_on" >= "starts_on");

-- A protocolo has at most one unfinished execution at a time.
CREATE UNIQUE INDEX "ejecuciones_protocolo_open_key" ON "ejecuciones" ("protocolo_id") WHERE "state" <> 'FINALIZED';

-- Grades are integers from 0 to 10; the result exists only with a grade.
ALTER TABLE "intentos" ADD CONSTRAINT "intentos_final_grade_check" CHECK ("final_grade" BETWEEN 0 AND 10);
ALTER TABLE "intentos" ADD CONSTRAINT "intentos_passed_check" CHECK (("passed" IS NULL) = ("final_grade" IS NULL));
