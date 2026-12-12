
-- CreateEnum
CREATE TYPE "propuesta_state" AS ENUM ('OPEN', 'IN_DEVELOPMENT', 'CLOSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "consulta_state" AS ENUM ('PENDING', 'ACCEPTED', 'DENIED', 'WITHDRAWN', 'SELECTED', 'CLOSED');

-- CreateTable
CREATE TABLE "propuestas_profesor" (
    "id" UUID NOT NULL,
    "profesor_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "state" "propuesta_state" NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "propuestas_profesor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "propuesta_archivos" (
    "propuesta_id" UUID NOT NULL,
    "archivo_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "propuesta_archivos_pkey" PRIMARY KEY ("propuesta_id","archivo_id")
);

-- CreateTable
CREATE TABLE "consultas" (
    "id" UUID NOT NULL,
    "propuesta_id" UUID NOT NULL,
    "alumno_id" UUID NOT NULL,
    "message" TEXT NOT NULL,
    "state" "consulta_state" NOT NULL DEFAULT 'PENDING',
    "response" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "consultas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "propuestas_profesor_profesor_id_idx" ON "propuestas_profesor"("profesor_id");

-- CreateIndex
CREATE INDEX "propuestas_profesor_state_idx" ON "propuestas_profesor"("state");

-- CreateIndex
CREATE UNIQUE INDEX "propuesta_archivos_archivo_id_key" ON "propuesta_archivos"("archivo_id");

-- CreateIndex
CREATE INDEX "consultas_alumno_id_state_idx" ON "consultas"("alumno_id", "state");

-- CreateIndex
CREATE UNIQUE INDEX "consultas_propuesta_id_alumno_id_key" ON "consultas"("propuesta_id", "alumno_id");

-- AddForeignKey
ALTER TABLE "propuestas_profesor" ADD CONSTRAINT "propuestas_profesor_profesor_id_fkey" FOREIGN KEY ("profesor_id") REFERENCES "profesores"("user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "propuesta_archivos" ADD CONSTRAINT "propuesta_archivos_propuesta_id_fkey" FOREIGN KEY ("propuesta_id") REFERENCES "propuestas_profesor"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "propuesta_archivos" ADD CONSTRAINT "propuesta_archivos_archivo_id_fkey" FOREIGN KEY ("archivo_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "consultas" ADD CONSTRAINT "consultas_propuesta_id_fkey" FOREIGN KEY ("propuesta_id") REFERENCES "propuestas_profesor"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "consultas" ADD CONSTRAINT "consultas_alumno_id_fkey" FOREIGN KEY ("alumno_id") REFERENCES "alumnos"("user_id") ON DELETE CASCADE ON UPDATE RESTRICT;

