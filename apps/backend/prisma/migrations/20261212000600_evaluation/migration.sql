
-- CreateEnum
CREATE TYPE "evaluacion_verdict" AS ENUM ('APPROVE', 'REJECT');

-- AlterTable
ALTER TABLE "protocolos" ADD COLUMN     "baseline_description" TEXT,
ADD COLUMN     "baseline_formato_id" UUID,
ADD COLUMN     "baseline_title" TEXT;

-- AlterTable
ALTER TABLE "sinodal_slots" ADD COLUMN     "due_date" DATE;

-- CreateTable
CREATE TABLE "sinodal_evaluaciones" (
    "protocolo_id" UUID NOT NULL,
    "slot" INTEGER NOT NULL,
    "round" INTEGER NOT NULL,
    "sinodal_id" UUID NOT NULL,
    "verdict" "evaluacion_verdict" NOT NULL,
    "archivo_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sinodal_evaluaciones_pkey" PRIMARY KEY ("protocolo_id","slot","round")
);

-- CreateTable
CREATE TABLE "protocolo_dictamenes" (
    "protocolo_id" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "approved" BOOLEAN NOT NULL,
    "reason" TEXT,
    "archivo_id" UUID NOT NULL,
    "uploaded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "academiaId" UUID,

    CONSTRAINT "protocolo_dictamenes_pkey" PRIMARY KEY ("protocolo_id","round")
);

-- CreateTable
CREATE TABLE "protocolo_formatos_anteriores" (
    "protocolo_id" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "archivo_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "academiaId" UUID,

    CONSTRAINT "protocolo_formatos_anteriores_pkey" PRIMARY KEY ("protocolo_id","round","archivo_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sinodal_evaluaciones_archivo_id_key" ON "sinodal_evaluaciones"("archivo_id");

-- CreateIndex
CREATE INDEX "sinodal_evaluaciones_sinodal_id_idx" ON "sinodal_evaluaciones"("sinodal_id");

-- CreateIndex
CREATE UNIQUE INDEX "protocolo_dictamenes_archivo_id_key" ON "protocolo_dictamenes"("archivo_id");

-- CreateIndex
CREATE UNIQUE INDEX "protocolo_formatos_anteriores_archivo_id_key" ON "protocolo_formatos_anteriores"("archivo_id");

-- AddForeignKey
ALTER TABLE "sinodal_evaluaciones" ADD CONSTRAINT "sinodal_evaluaciones_protocolo_id_slot_fkey" FOREIGN KEY ("protocolo_id", "slot") REFERENCES "sinodal_slots"("protocolo_id", "slot") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sinodal_evaluaciones" ADD CONSTRAINT "sinodal_evaluaciones_sinodal_id_fkey" FOREIGN KEY ("sinodal_id") REFERENCES "profesores"("user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sinodal_evaluaciones" ADD CONSTRAINT "sinodal_evaluaciones_archivo_id_fkey" FOREIGN KEY ("archivo_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "protocolo_dictamenes" ADD CONSTRAINT "protocolo_dictamenes_protocolo_id_fkey" FOREIGN KEY ("protocolo_id") REFERENCES "protocolos"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "protocolo_dictamenes" ADD CONSTRAINT "protocolo_dictamenes_archivo_id_fkey" FOREIGN KEY ("archivo_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "protocolo_dictamenes" ADD CONSTRAINT "protocolo_dictamenes_academiaId_fkey" FOREIGN KEY ("academiaId") REFERENCES "academias"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "protocolo_formatos_anteriores" ADD CONSTRAINT "protocolo_formatos_anteriores_protocolo_id_fkey" FOREIGN KEY ("protocolo_id") REFERENCES "protocolos"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "protocolo_formatos_anteriores" ADD CONSTRAINT "protocolo_formatos_anteriores_archivo_id_fkey" FOREIGN KEY ("archivo_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "protocolo_formatos_anteriores" ADD CONSTRAINT "protocolo_formatos_anteriores_academiaId_fkey" FOREIGN KEY ("academiaId") REFERENCES "academias"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Hand-written
ALTER TABLE "sinodal_evaluaciones" ADD CONSTRAINT "sinodal_evaluaciones_round_check" CHECK ("round" IN (1, 2));
ALTER TABLE "protocolo_dictamenes" ADD CONSTRAINT "protocolo_dictamenes_round_check" CHECK ("round" IN (1, 2));
ALTER TABLE "protocolo_dictamenes" ADD CONSTRAINT "protocolo_dictamenes_reason_check"
  CHECK ("approved" OR ("reason" IS NOT NULL AND length(btrim("reason")) > 0));
