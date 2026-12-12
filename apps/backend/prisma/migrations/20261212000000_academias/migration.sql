-- Academias: optional jefe (a profesor heading at most one), explicit membership table,
-- editable non-unique name. Replaces the implicit many-to-many.

DROP TABLE "_AcademiaToProfesor";
DROP INDEX "academias_nombre_key";

ALTER TABLE "academias"
    ADD COLUMN "jefe_id" UUID,
    ADD COLUMN "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "academias" ALTER COLUMN "updated_at" DROP DEFAULT;

CREATE TABLE "academia_miembros" (
    "academia_id" UUID NOT NULL,
    "profesor_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "academia_miembros_pkey" PRIMARY KEY ("academia_id","profesor_id")
);

CREATE UNIQUE INDEX "academias_jefe_id_key" ON "academias"("jefe_id");
CREATE INDEX "academia_miembros_profesor_id_idx" ON "academia_miembros"("profesor_id");

ALTER TABLE "academias" ADD CONSTRAINT "academias_jefe_id_fkey" FOREIGN KEY ("jefe_id") REFERENCES "profesores"("user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "academia_miembros" ADD CONSTRAINT "academia_miembros_academia_id_fkey" FOREIGN KEY ("academia_id") REFERENCES "academias"("id") ON DELETE CASCADE ON UPDATE RESTRICT;
ALTER TABLE "academia_miembros" ADD CONSTRAINT "academia_miembros_profesor_id_fkey" FOREIGN KEY ("profesor_id") REFERENCES "profesores"("user_id") ON DELETE CASCADE ON UPDATE RESTRICT;
