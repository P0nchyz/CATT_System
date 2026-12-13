-- AlterEnum
ALTER TYPE "canal_item_kind" ADD VALUE 'ASSIGNMENT';
-- CreateTable
CREATE TABLE "canal_tareas" (
    "item_id" UUID NOT NULL,
    "due_on" DATE,
    "max_points" INTEGER,
    CONSTRAINT "canal_tareas_pkey" PRIMARY KEY ("item_id")
);
-- CreateTable
CREATE TABLE "canal_criterios" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "max_points" INTEGER NOT NULL,
    CONSTRAINT "canal_criterios_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "canal_entregas" (
    "item_id" UUID NOT NULL,
    "submitted_by_id" UUID NOT NULL,
    "text" TEXT NOT NULL,
    "submitted_at" TIMESTAMPTZ(6) NOT NULL,
    "submitted_on" DATE NOT NULL,
    CONSTRAINT "canal_entregas_pkey" PRIMARY KEY ("item_id")
);
-- CreateTable
CREATE TABLE "canal_entrega_archivos" (
    "item_id" UUID NOT NULL,
    "archivo_id" UUID NOT NULL,
    CONSTRAINT "canal_entrega_archivos_pkey" PRIMARY KEY ("item_id","archivo_id")
);
-- CreateTable
CREATE TABLE "canal_calificaciones" (
    "item_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    "points" INTEGER NOT NULL,
    "comment" TEXT NOT NULL DEFAULT '',
    "graded_by_id" UUID NOT NULL,
    "graded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "canal_calificaciones_pkey" PRIMARY KEY ("item_id","alumno_id")
);
-- CreateTable
CREATE TABLE "canal_calificacion_criterios" (
    "item_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    "criterio_id" UUID NOT NULL,
    "points" INTEGER NOT NULL,
    CONSTRAINT "canal_calificacion_criterios_pkey" PRIMARY KEY ("item_id","alumno_id","criterio_id")
);
-- CreateIndex
CREATE UNIQUE INDEX "canal_criterios_item_id_position_key" ON "canal_criterios"("item_id", "position");
-- CreateIndex
CREATE UNIQUE INDEX "canal_entrega_archivos_archivo_id_key" ON "canal_entrega_archivos"("archivo_id");
-- AddForeignKey
ALTER TABLE "canal_tareas" ADD CONSTRAINT "canal_tareas_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "canal_items"("id") ON DELETE CASCADE ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_criterios" ADD CONSTRAINT "canal_criterios_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "canal_tareas"("item_id") ON DELETE CASCADE ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_entregas" ADD CONSTRAINT "canal_entregas_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "canal_items"("id") ON DELETE CASCADE ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_entregas" ADD CONSTRAINT "canal_entregas_submitted_by_id_fkey" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_entrega_archivos" ADD CONSTRAINT "canal_entrega_archivos_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "canal_entregas"("item_id") ON DELETE CASCADE ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_entrega_archivos" ADD CONSTRAINT "canal_entrega_archivos_archivo_id_fkey" FOREIGN KEY ("archivo_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_calificaciones" ADD CONSTRAINT "canal_calificaciones_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "canal_items"("id") ON DELETE CASCADE ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_calificaciones" ADD CONSTRAINT "canal_calificaciones_alumno_id_fkey" FOREIGN KEY ("alumno_id") REFERENCES "alumnos"("user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_calificaciones" ADD CONSTRAINT "canal_calificaciones_graded_by_id_fkey" FOREIGN KEY ("graded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_calificacion_criterios" ADD CONSTRAINT "canal_calificacion_criterios_item_id_alumno_id_fkey" FOREIGN KEY ("item_id", "alumno_id") REFERENCES "canal_calificaciones"("item_id", "alumno_id") ON DELETE CASCADE ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_calificacion_criterios" ADD CONSTRAINT "canal_calificacion_criterios_criterio_id_fkey" FOREIGN KEY ("criterio_id") REFERENCES "canal_criterios"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- Points are whole numbers; a maximum, when there is one, is positive.
ALTER TABLE "canal_tareas" ADD CONSTRAINT "canal_tareas_max_points_check" CHECK ("max_points" IS NULL OR "max_points" > 0);
ALTER TABLE "canal_criterios" ADD CONSTRAINT "canal_criterios_max_points_check" CHECK ("max_points" > 0);
ALTER TABLE "canal_calificaciones" ADD CONSTRAINT "canal_calificaciones_points_check" CHECK ("points" >= 0);
ALTER TABLE "canal_calificacion_criterios" ADD CONSTRAINT "canal_calificacion_criterios_points_check" CHECK ("points" >= 0);
