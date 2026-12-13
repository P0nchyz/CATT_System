-- AlterTable
ALTER TABLE "canal_reuniones" ADD COLUMN     "invited_roles" "tt_role"[];
-- AlterTable
ALTER TABLE "canal_asistencias" ADD COLUMN     "will_attend" BOOLEAN,
ALTER COLUMN "status" DROP NOT NULL;

UPDATE "canal_reuniones" SET "invited_roles" = '{}' WHERE "invited_roles" IS NULL;
ALTER TABLE "canal_reuniones" ALTER COLUMN "invited_roles" SET NOT NULL;
