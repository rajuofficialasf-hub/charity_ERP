-- The files an email carries, pinned when the message is queued: the photo email of a Qurbani
-- animal attaches the three photos it was pressed with, also on a retry or a resend.
ALTER TABLE "outbound_messages" ADD COLUMN "attachments" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "outbound_messages" ADD CONSTRAINT "outbound_messages_attachments_check"
  CHECK (jsonb_typeof("attachments") = 'array');
