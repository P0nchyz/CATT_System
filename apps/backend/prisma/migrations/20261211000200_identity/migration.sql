-- Identity phase. Assumes no user data yet (pre-release): EMPLEADO rows or accounts without a status would fail this migration.

-- CreateEnum
CREATE TYPE "account_status" AS ENUM ('PENDING_REVIEW', 'ACTIVE', 'DENIED', 'DISABLED');

-- CreateEnum
CREATE TYPE "invitation_purpose" AS ENUM ('INVITE', 'PASSWORD_RESET');

-- CreateEnum
CREATE TYPE "throttle_subject" AS ENUM ('USERNAME', 'IP');

-- AlterEnum
BEGIN;
CREATE TYPE "user_type_new" AS ENUM ('ALUMNO', 'PROFESOR', 'PERSONAL_CATT', 'DIRECTOR_EXTERNO');
ALTER TABLE "users" ALTER COLUMN "type" TYPE "user_type_new" USING ("type"::text::"user_type_new");
ALTER TYPE "user_type" RENAME TO "user_type_old";
ALTER TYPE "user_type_new" RENAME TO "user_type";
DROP TYPE "user_type_old";
COMMIT;

-- DropForeignKey
ALTER TABLE "empleados" DROP CONSTRAINT "empleados_user_id_fkey";

-- DropForeignKey
ALTER TABLE "profesores" DROP CONSTRAINT "profesores_user_id_fkey";

-- AlterTable
ALTER TABLE "accounts" ADD COLUMN     "denial_reason" TEXT,
ADD COLUMN     "reviewed_at" TIMESTAMPTZ(6),
ADD COLUMN     "reviewed_by_id" UUID,
ADD COLUMN     "status" "account_status" NOT NULL;

-- AlterTable
ALTER TABLE "user_emails" DROP COLUMN "verified_at";

-- AlterTable
ALTER TABLE "credentials" DROP COLUMN "failed_login_attempts",
DROP COLUMN "locked_until";

-- DropTable
DROP TABLE "empleados";

-- CreateTable
CREATE TABLE "invitations" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" "invitation_purpose" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "created_by_id" UUID,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_throttle" (
    "subject_type" "throttle_subject" NOT NULL,
    "subject" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "last_failure_at" TIMESTAMPTZ(6),
    "locked_until" TIMESTAMPTZ(6),

    CONSTRAINT "login_throttle_pkey" PRIMARY KEY ("subject_type","subject")
);

-- CreateIndex
CREATE UNIQUE INDEX "invitations_token_hash_key" ON "invitations"("token_hash");

-- CreateIndex
CREATE INDEX "invitations_user_id_purpose_idx" ON "invitations"("user_id", "purpose");

-- CreateIndex
CREATE INDEX "invitations_expires_at_idx" ON "invitations"("expires_at");

-- CreateIndex
CREATE INDEX "login_throttle_last_failure_at_idx" ON "login_throttle"("last_failure_at");

-- CreateIndex
CREATE INDEX "accounts_status_idx" ON "accounts"("status");

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "profesores" ADD CONSTRAINT "profesores_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE RESTRICT;


-- One open (unused, unrevoked) link per user and purpose. Expiry is handled by the service,
-- which revokes the previous link when issuing a new one.
CREATE UNIQUE INDEX "invitations_one_open_per_user_purpose"
  ON "invitations"("user_id", "purpose")
  WHERE "used_at" IS NULL AND "revoked_at" IS NULL;

-- Revoke all sessions of a user (connect-pg-simple stores the user id inside `sess`).
CREATE INDEX "IDX_session_user_id" ON "session" ((("sess" ->> 'userId')));
