-- Hand-written: Prisma cannot express these partial unique indexes in migrations.
-- At most one primary email / phone per user. Non-primary rows are unconstrained.
CREATE UNIQUE INDEX "user_emails_one_primary_per_user"
  ON "user_emails" ("user_id") WHERE "is_primary";

CREATE UNIQUE INDEX "user_phones_one_primary_per_user"
  ON "user_phones" ("user_id") WHERE "is_primary";
