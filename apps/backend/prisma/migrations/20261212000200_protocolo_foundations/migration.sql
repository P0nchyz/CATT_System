-- CreateEnum
CREATE TYPE "calendar_event_kind" AS ENUM ('INFORMATIONAL', 'REGISTRATION', 'HOLIDAY');

-- DropForeignKey
ALTER TABLE "alumnos" DROP CONSTRAINT "alumnos_protocolo_id_fkey";

-- DropIndex
DROP INDEX "alumnos_protocolo_id_idx";

-- AlterTable
ALTER TABLE "alumnos" DROP COLUMN "protocolo_id";

-- AlterTable
-- Existing periods get a placeholder (5 and 5); personal_CATT edits them on the period.
ALTER TABLE "periodos" ADD COLUMN     "max_directores_por_profesor" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "max_sinodales_por_profesor" INTEGER NOT NULL DEFAULT 5;
ALTER TABLE "periodos" ALTER COLUMN "max_directores_por_profesor" DROP DEFAULT,
ALTER COLUMN "max_sinodales_por_profesor" DROP DEFAULT;

-- AlterTable
ALTER TABLE "calendar_events" ADD COLUMN     "kind" "calendar_event_kind" NOT NULL DEFAULT 'INFORMATIONAL';

-- DropTable
DROP TABLE "protocolos";

-- CreateTable
CREATE TABLE "archivos" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "uploaded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "archivos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "archivos_key_key" ON "archivos"("key");

-- CreateIndex
CREATE INDEX "archivos_uploaded_by_id_idx" ON "archivos"("uploaded_by_id");

-- AddForeignKey
ALTER TABLE "archivos" ADD CONSTRAINT "archivos_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Hand-written: rules Prisma cannot express.
CREATE UNIQUE INDEX "calendar_events_one_registration_per_periodo"
    ON "calendar_events"("periodo_id") WHERE "kind" = 'REGISTRATION';

ALTER TABLE "periodos"
    ADD CONSTRAINT "periodos_limits_check"
    CHECK ("max_directores_por_profesor" >= 0 AND "max_sinodales_por_profesor" >= 0);
