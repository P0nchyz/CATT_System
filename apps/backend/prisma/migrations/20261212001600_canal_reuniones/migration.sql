-- CreateEnum
CREATE TYPE "asistencia_status" AS ENUM ('PRESENT', 'ABSENT', 'EXCUSED');
-- AlterEnum
ALTER TYPE "tt_role" ADD VALUE 'ALUMNO';
-- AlterEnum
ALTER TYPE "canal_item_kind" ADD VALUE 'MEETING';
-- CreateTable
CREATE TABLE "canal_reuniones" (
    "item_id" UUID NOT NULL,
    "held_on" DATE NOT NULL,
    "held_at" TEXT NOT NULL,
    "place" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "canal_reuniones_pkey" PRIMARY KEY ("item_id")
);
-- CreateTable
CREATE TABLE "canal_asistencias" (
    "item_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "asistencia_status" NOT NULL,
    "marked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "canal_asistencias_pkey" PRIMARY KEY ("item_id","user_id")
);
-- AddForeignKey
ALTER TABLE "canal_reuniones" ADD CONSTRAINT "canal_reuniones_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "canal_items"("id") ON DELETE CASCADE ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_asistencias" ADD CONSTRAINT "canal_asistencias_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "canal_items"("id") ON DELETE CASCADE ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_asistencias" ADD CONSTRAINT "canal_asistencias_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "canal_reuniones" ADD CONSTRAINT "canal_reuniones_held_at_check" CHECK ("held_at" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
