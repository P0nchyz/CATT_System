
-- AlterTable
ALTER TABLE "protocolos" ADD COLUMN     "propuesta_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "protocolos_propuesta_id_key" ON "protocolos"("propuesta_id");

-- AddForeignKey
ALTER TABLE "protocolos" ADD CONSTRAINT "protocolos_propuesta_id_fkey" FOREIGN KEY ("propuesta_id") REFERENCES "propuestas_profesor"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

