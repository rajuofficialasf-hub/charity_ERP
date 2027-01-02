-- The confirmation of a refresh-token rotation (docs/architecture/AUTH.md, "Tokens and device
-- sessions"): a rotation is confirmed once an access token it issued is used. While it is not, the
-- previous token retries a lost answer instead of counting as theft. Sessions from before count as
-- confirmed, so they behave as they did.
ALTER TABLE "device_sessions" ADD COLUMN "rotated_at" TIMESTAMPTZ(6);
ALTER TABLE "device_sessions" ADD COLUMN "rotation_confirmed" BOOLEAN NOT NULL DEFAULT true;
-- the unconfirmed token a retry replaced: presented after the grace, two parties hold the session
ALTER TABLE "device_sessions" ADD COLUMN "superseded_token_hash" TEXT;

-- The status-log guard lets the three columns change along with the rotation.
DROP TRIGGER IF EXISTS device_sessions_status_log ON "device_sessions";
CREATE TRIGGER device_sessions_status_log BEFORE UPDATE OR DELETE ON "device_sessions" FOR EACH ROW
  EXECUTE FUNCTION guard_status_log('refresh_token_hash', 'previous_token_hash', 'last_seen_at', 'last_ip',
    'revoked_at', 'revoked_by', 'revoke_reason', 'local_key', 'local_key_recovered_at', 'pending_count',
    'pending_reported_at', 'rotated_at', 'rotation_confirmed', 'superseded_token_hash');
