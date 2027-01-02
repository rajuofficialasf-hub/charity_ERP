-- Reverses 20270101090000_refresh_rotation_confirmed (every migration ships its hand-written reverse):
-- every replay of the previous refresh token is refused or taken as theft again.
DROP TRIGGER IF EXISTS device_sessions_status_log ON "device_sessions";
CREATE TRIGGER device_sessions_status_log BEFORE UPDATE OR DELETE ON "device_sessions" FOR EACH ROW
  EXECUTE FUNCTION guard_status_log('refresh_token_hash', 'previous_token_hash', 'last_seen_at', 'last_ip',
    'revoked_at', 'revoked_by', 'revoke_reason', 'local_key', 'local_key_recovered_at', 'pending_count',
    'pending_reported_at');
ALTER TABLE "device_sessions" DROP COLUMN IF EXISTS "superseded_token_hash";
ALTER TABLE "device_sessions" DROP COLUMN IF EXISTS "rotation_confirmed";
ALTER TABLE "device_sessions" DROP COLUMN IF EXISTS "rotated_at";
