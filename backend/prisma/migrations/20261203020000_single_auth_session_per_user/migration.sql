BEGIN;

ALTER TABLE "auth_sessions"
  ADD COLUMN "previous_token" JSONB,
  ALTER COLUMN "token_hash" DROP NOT NULL,
  ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;

WITH ranked AS (
  SELECT *, row_number() OVER (
    PARTITION BY "user_id" ORDER BY "created_at" DESC, "id" DESC
  ) AS session_rank
  FROM "auth_sessions"
), merged AS (
  UPDATE "auth_sessions" AS retained
  SET "previous_token" = jsonb_build_object(
    'tokenHash', previous."token_hash",
    'lastActivity', previous."last_activity" AT TIME ZONE 'UTC',
    'expiresAt', previous."expires_at" AT TIME ZONE 'UTC'
  )
  FROM ranked AS latest
  JOIN ranked AS previous ON previous."user_id" = latest."user_id" AND previous.session_rank = 2
  WHERE retained."id" = latest."id" AND latest.session_rank = 1
)
DELETE FROM "auth_sessions" AS retired
USING ranked
WHERE retired."id" = ranked."id" AND ranked.session_rank > 1;

DROP INDEX "auth_sessions_user_recent_idx";
CREATE UNIQUE INDEX "auth_sessions_user_id_key" ON "auth_sessions" ("user_id");
CREATE INDEX "auth_sessions_previous_token_hash_idx"
  ON "auth_sessions" (("previous_token" #> ARRAY['tokenHash']::TEXT[]));

CREATE FUNCTION audit_auth_session_write() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  context JSONB := NULLIF(current_setting('app.audit_context', true), '')::JSONB;
  before_row JSONB := to_jsonb(OLD) - ARRAY['token_hash', 'previous_token'];
  after_row JSONB := to_jsonb(NEW) - ARRAY['token_hash', 'previous_token'];
BEGIN
  INSERT INTO "audit_logs" (
    "user_id", "action", "target_table", "target_key", "operation", "changes", "transaction_id"
  ) VALUES (
    COALESCE((context ->> 'userId')::INTEGER, NEW."user_id", OLD."user_id"),
    (context ->> 'action')::"audit_action", TG_TABLE_NAME, COALESCE(NEW."id", OLD."id"), TG_OP,
    jsonb_build_object('before', before_row, 'after', after_row), pg_current_xact_id()::TEXT
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER "audit_application_write" ON "auth_sessions";
CREATE TRIGGER "audit_application_write"
AFTER INSERT OR UPDATE OR DELETE ON "auth_sessions"
FOR EACH ROW
WHEN ((NULLIF(current_setting('app.audit_context', true), '')::JSONB ->> 'action')
  IN ('inicio_sesion', 'cierre_sesion'))
EXECUTE FUNCTION audit_auth_session_write();

COMMIT;
