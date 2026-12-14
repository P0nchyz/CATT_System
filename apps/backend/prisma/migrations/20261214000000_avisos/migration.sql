-- CreateTable
CREATE TABLE "avisos" (
    "id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "audience" "user_type"[],
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "expires_on" DATE,
    "imagen_id" UUID,
    "imagen_feed_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "edited_at" TIMESTAMPTZ(6),

    CONSTRAINT "avisos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aviso_archivos" (
    "aviso_id" UUID NOT NULL,
    "archivo_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aviso_archivos_pkey" PRIMARY KEY ("aviso_id","archivo_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "avisos_imagen_id_key" ON "avisos"("imagen_id");

-- CreateIndex
CREATE UNIQUE INDEX "avisos_imagen_feed_id_key" ON "avisos"("imagen_feed_id");

-- CreateIndex
CREATE INDEX "avisos_pinned_created_at_idx" ON "avisos"("pinned", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "aviso_archivos_archivo_id_key" ON "aviso_archivos"("archivo_id");

-- AddForeignKey
ALTER TABLE "avisos" ADD CONSTRAINT "avisos_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "avisos" ADD CONSTRAINT "avisos_imagen_id_fkey" FOREIGN KEY ("imagen_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "avisos" ADD CONSTRAINT "avisos_imagen_feed_id_fkey" FOREIGN KEY ("imagen_feed_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "aviso_archivos" ADD CONSTRAINT "aviso_archivos_aviso_id_fkey" FOREIGN KEY ("aviso_id") REFERENCES "avisos"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "aviso_archivos" ADD CONSTRAINT "aviso_archivos_archivo_id_fkey" FOREIGN KEY ("archivo_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

