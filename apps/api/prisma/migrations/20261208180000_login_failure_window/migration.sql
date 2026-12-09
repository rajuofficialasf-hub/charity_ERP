-- The time of the last failed sign-in of an account, so the count of failures starts again once the
-- window has passed without one (docs/architecture/AUTH.md, "Lockout after failed attempts").
-- Existing rows keep NULL: a count without a time is read as older than the window.
ALTER TABLE "users" ADD COLUMN "last_failed_login_at" TIMESTAMPTZ(6);
