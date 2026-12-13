-- CreateEnum
CREATE TYPE "tt_role" AS ENUM ('DIRECTOR', 'SINODAL', 'PROFESOR_SEGUIMIENTO', 'PROFESOR_TITULAR');
-- CreateEnum
CREATE TYPE "canal_item_kind" AS ENUM ('ANNOUNCEMENT');
-- AlterEnum
ALTER TYPE "conversation_kind" ADD VALUE 'CHANNEL';
-- CreateTable
CREATE TABLE "canal_items" (
    "id" UUID NOT NULL,
    "ejecucion_id" UUID NOT NULL,
    "kind" "canal_item_kind" NOT NULL,
    "author_id" UUID NOT NULL,
    "author_role" "tt_role" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "visible_roles" "tt_role"[],
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "edited_at" TIMESTAMPTZ(6),
    CONSTRAINT "canal_items_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "canal_item_archivos" (
    "item_id" UUID NOT NULL,
    "archivo_id" UUID NOT NULL,
    CONSTRAINT "canal_item_archivos_pkey" PRIMARY KEY ("item_id","archivo_id")
);
-- CreateTable
CREATE TABLE "canal_comentarios" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "edited_at" TIMESTAMPTZ(6),
    "deleted_at" TIMESTAMPTZ(6),
    CONSTRAINT "canal_comentarios_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "canal_items_ejecucion_id_created_at_idx" ON "canal_items"("ejecucion_id", "created_at");
-- CreateIndex
CREATE INDEX "canal_items_author_id_idx" ON "canal_items"("author_id");
-- CreateIndex
CREATE UNIQUE INDEX "canal_item_archivos_archivo_id_key" ON "canal_item_archivos"("archivo_id");
-- CreateIndex
CREATE INDEX "canal_comentarios_item_id_created_at_idx" ON "canal_comentarios"("item_id", "created_at");
-- AddForeignKey
ALTER TABLE "canal_items" ADD CONSTRAINT "canal_items_ejecucion_id_fkey" FOREIGN KEY ("ejecucion_id") REFERENCES "ejecuciones"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_items" ADD CONSTRAINT "canal_items_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_item_archivos" ADD CONSTRAINT "canal_item_archivos_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "canal_items"("id") ON DELETE CASCADE ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_item_archivos" ADD CONSTRAINT "canal_item_archivos_archivo_id_fkey" FOREIGN KEY ("archivo_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_comentarios" ADD CONSTRAINT "canal_comentarios_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "canal_items"("id") ON DELETE CASCADE ON UPDATE RESTRICT;
-- AddForeignKey
ALTER TABLE "canal_comentarios" ADD CONSTRAINT "canal_comentarios_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- A publication has a title and a body; a comment is never empty unless deleted.
ALTER TABLE "canal_items" ADD CONSTRAINT "canal_items_title_check" CHECK (length(btrim("title")) > 0);
ALTER TABLE "canal_comentarios" ADD CONSTRAINT "canal_comentarios_body_check" CHECK ("deleted_at" IS NOT NULL OR length(btrim("body")) > 0);
