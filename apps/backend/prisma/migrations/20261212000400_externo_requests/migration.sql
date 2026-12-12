-- No flow created directores_externos rows before this step; refuse to run over unexpected data
-- rather than guess values for the new NOT NULL columns.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "directores_externos") THEN
    RAISE EXCEPTION 'directores_externos is not empty: migrate its rows by hand first';
  END IF;
END $$;


-- AlterTable
ALTER TABLE "directores_externos" DROP COLUMN "cedula_profesional",
DROP COLUMN "cedula_profesional_url",
DROP COLUMN "cv_url",
ADD COLUMN     "cedula" TEXT NOT NULL,
ADD COLUMN     "cedula_file_id" UUID NOT NULL,
ADD COLUMN     "cv_id" UUID NOT NULL;

-- CreateTable
CREATE TABLE "solicitudes_director_externo" (
    "protocolo_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "second_last_name" TEXT,
    "email" CITEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "cedula" TEXT NOT NULL,
    "cv_id" UUID NOT NULL,
    "cedula_file_id" UUID NOT NULL,

    CONSTRAINT "solicitudes_director_externo_pkey" PRIMARY KEY ("protocolo_id","position")
);

-- CreateIndex
CREATE UNIQUE INDEX "solicitudes_director_externo_cv_id_key" ON "solicitudes_director_externo"("cv_id");

-- CreateIndex
CREATE UNIQUE INDEX "solicitudes_director_externo_cedula_file_id_key" ON "solicitudes_director_externo"("cedula_file_id");

-- CreateIndex
CREATE INDEX "solicitudes_director_externo_cedula_idx" ON "solicitudes_director_externo"("cedula");

-- CreateIndex
CREATE UNIQUE INDEX "directores_externos_cedula_key" ON "directores_externos"("cedula");

-- CreateIndex
CREATE UNIQUE INDEX "directores_externos_cv_id_key" ON "directores_externos"("cv_id");

-- CreateIndex
CREATE UNIQUE INDEX "directores_externos_cedula_file_id_key" ON "directores_externos"("cedula_file_id");

-- AddForeignKey
ALTER TABLE "directores_externos" ADD CONSTRAINT "directores_externos_cv_id_fkey" FOREIGN KEY ("cv_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "directores_externos" ADD CONSTRAINT "directores_externos_cedula_file_id_fkey" FOREIGN KEY ("cedula_file_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "solicitudes_director_externo" ADD CONSTRAINT "solicitudes_director_externo_protocolo_id_position_fkey" FOREIGN KEY ("protocolo_id", "position") REFERENCES "protocolo_directores"("protocolo_id", "position") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "solicitudes_director_externo" ADD CONSTRAINT "solicitudes_director_externo_cv_id_fkey" FOREIGN KEY ("cv_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "solicitudes_director_externo" ADD CONSTRAINT "solicitudes_director_externo_cedula_file_id_fkey" FOREIGN KEY ("cedula_file_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Hand-written: a director row is a profesor, an externo account or (when neither is set) an
-- externo request row. The service guarantees exactly one; the database only forbids both.
ALTER TABLE "protocolo_directores" DROP CONSTRAINT "protocolo_directores_one_person_check";
ALTER TABLE "protocolo_directores" ADD CONSTRAINT "protocolo_directores_not_both_check"
  CHECK (NOT ("profesor_id" IS NOT NULL AND "externo_id" IS NOT NULL));
-- A request is 7 to 8 digits for the cédula.
ALTER TABLE "solicitudes_director_externo" ADD CONSTRAINT "solicitudes_cedula_check"
  CHECK ("cedula" ~ '^[0-9]{7,8}$');
ALTER TABLE "directores_externos" ADD CONSTRAINT "directores_externos_cedula_check"
  CHECK ("cedula" ~ '^[0-9]{7,8}$');
