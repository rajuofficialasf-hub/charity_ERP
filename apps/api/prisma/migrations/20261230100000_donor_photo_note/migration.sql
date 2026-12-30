-- A donor's photo comment (docs/database/DATABASE_SCHEMA.md, "donors"): why the photos of their
-- animals could not reach them, written by an official; the close of a Qurbani session waits until
-- every donor has the photo email or this comment.
ALTER TABLE "donors"
  ADD COLUMN "photo_note" TEXT,
  ADD COLUMN "photo_note_by" UUID,
  ADD COLUMN "photo_note_at" TIMESTAMPTZ(6);
ALTER TABLE "donors" ADD CONSTRAINT "donors_photo_note_by_fkey" FOREIGN KEY ("photo_note_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "donors_photo_note_by_idx" ON "donors"("photo_note_by");
ALTER TABLE "donors" ADD CONSTRAINT "donors_photo_note_check"
  CHECK (CASE WHEN "photo_note" IS NULL THEN "photo_note_by" IS NULL AND "photo_note_at" IS NULL
              ELSE "photo_note_by" IS NOT NULL AND "photo_note_at" IS NOT NULL
                   AND btrim("photo_note") <> '' AND char_length("photo_note") <= 500
         END);
