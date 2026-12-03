BEGIN;

-- Ordenar por la hora del INSERT, después de adquirir el bloqueo del usuario.
ALTER TABLE "auth_sessions"
  ALTER COLUMN "created_at" SET DEFAULT statement_timestamp();

WITH ranked_sessions AS (
  SELECT "id", ROW_NUMBER() OVER (
    PARTITION BY "user_id" ORDER BY "created_at" DESC, "id" DESC
  ) AS position
  FROM "auth_sessions"
)
DELETE FROM "auth_sessions"
USING ranked_sessions
WHERE "auth_sessions"."id" = ranked_sessions."id" AND ranked_sessions.position > 2;

CREATE INDEX "auth_sessions_user_recent_idx"
  ON "auth_sessions" ("user_id", "created_at" DESC, "id" DESC);

COMMIT;
