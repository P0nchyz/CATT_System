-- CreateTable
CREATE TABLE "periodos" (
    "id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "term" INTEGER NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "periodos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calendar_events" (
    "id" UUID NOT NULL,
    "periodo_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "calendar_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "simulated_clock" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "today" DATE NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "simulated_clock_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "periodos_year_term_key" ON "periodos"("year", "term");

-- CreateIndex
CREATE INDEX "calendar_events_periodo_id_starts_on_idx" ON "calendar_events"("periodo_id", "starts_on");

-- AddForeignKey
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_periodo_id_fkey" FOREIGN KEY ("periodo_id") REFERENCES "periodos"("id") ON DELETE CASCADE ON UPDATE RESTRICT;


-- Hand-written: rules Prisma cannot express.
ALTER TABLE "periodos"
    ADD CONSTRAINT "periodos_term_check" CHECK ("term" IN (1, 2)),
    ADD CONSTRAINT "periodos_range_check" CHECK ("ends_on" >= "starts_on"),
    -- Periods never overlap (gaps are fine). Race-proof, unlike a check in the service.
    ADD CONSTRAINT "periodos_no_overlap"
        EXCLUDE USING gist (daterange("starts_on", "ends_on", '[]') WITH &&);

ALTER TABLE "calendar_events"
    ADD CONSTRAINT "calendar_events_range_check" CHECK ("ends_on" >= "starts_on");

ALTER TABLE "simulated_clock" ADD CONSTRAINT "simulated_clock_single_row" CHECK ("id" = 1);
