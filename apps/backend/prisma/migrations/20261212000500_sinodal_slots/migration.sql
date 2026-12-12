
-- CreateTable
CREATE TABLE "sinodal_slots" (
    "protocolo_id" UUID NOT NULL,
    "slot" INTEGER NOT NULL,
    "academia_id" UUID,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "sinodal_id" UUID,
    "assigned_at" TIMESTAMPTZ(6),
    "assigned_by_id" UUID,

    CONSTRAINT "sinodal_slots_pkey" PRIMARY KEY ("protocolo_id","slot")
);

-- CreateTable
CREATE TABLE "sinodal_voluntarios" (
    "protocolo_id" UUID NOT NULL,
    "slot" INTEGER NOT NULL,
    "profesor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sinodal_voluntarios_pkey" PRIMARY KEY ("protocolo_id","slot","profesor_id")
);

-- CreateIndex
CREATE INDEX "sinodal_slots_academia_id_idx" ON "sinodal_slots"("academia_id");

-- CreateIndex
CREATE INDEX "sinodal_slots_sinodal_id_idx" ON "sinodal_slots"("sinodal_id");

-- CreateIndex
CREATE UNIQUE INDEX "sinodal_slots_protocolo_id_sinodal_id_key" ON "sinodal_slots"("protocolo_id", "sinodal_id");

-- CreateIndex
CREATE INDEX "sinodal_voluntarios_profesor_id_idx" ON "sinodal_voluntarios"("profesor_id");

-- AddForeignKey
ALTER TABLE "sinodal_slots" ADD CONSTRAINT "sinodal_slots_protocolo_id_fkey" FOREIGN KEY ("protocolo_id") REFERENCES "protocolos"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sinodal_slots" ADD CONSTRAINT "sinodal_slots_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sinodal_slots" ADD CONSTRAINT "sinodal_slots_sinodal_id_fkey" FOREIGN KEY ("sinodal_id") REFERENCES "profesores"("user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sinodal_voluntarios" ADD CONSTRAINT "sinodal_voluntarios_protocolo_id_slot_fkey" FOREIGN KEY ("protocolo_id", "slot") REFERENCES "sinodal_slots"("protocolo_id", "slot") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sinodal_voluntarios" ADD CONSTRAINT "sinodal_voluntarios_profesor_id_fkey" FOREIGN KEY ("profesor_id") REFERENCES "profesores"("user_id") ON DELETE CASCADE ON UPDATE RESTRICT;


-- Hand-written
ALTER TABLE "sinodal_slots" ADD CONSTRAINT "sinodal_slots_slot_check" CHECK ("slot" IN (1, 2, 3));
-- A slot is published only while it has no sinodal.
ALTER TABLE "sinodal_slots" ADD CONSTRAINT "sinodal_slots_published_check"
  CHECK (NOT ("published" AND "sinodal_id" IS NOT NULL));
