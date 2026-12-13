-- AlterTable
ALTER TABLE "intentos" ADD COLUMN     "presentation_grade" INTEGER,
ADD COLUMN     "seguimiento_grade" INTEGER;

ALTER TABLE "intentos" ADD CONSTRAINT "intentos_seguimiento_grade_check" CHECK ("seguimiento_grade" BETWEEN 0 AND 2);
ALTER TABLE "intentos" ADD CONSTRAINT "intentos_presentation_grade_check" CHECK ("presentation_grade" BETWEEN 0 AND 8);
-- The final grade is exactly the sum of the two parts.
ALTER TABLE "intentos" ADD CONSTRAINT "intentos_final_is_sum_check" CHECK ("final_grade" IS NULL OR "final_grade" = "seguimiento_grade" + "presentation_grade");
