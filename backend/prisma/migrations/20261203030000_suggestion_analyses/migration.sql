CREATE TABLE "suggestion_analyses" (
  "id" SERIAL NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "user_id" INTEGER NOT NULL,
  "model" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "payload" JSONB,
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "suggestion_analyses_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "suggestion_analyses_fingerprint_status_created_at_idx"
  ON "suggestion_analyses"("fingerprint", "status", "created_at");
CREATE INDEX "suggestion_analyses_created_at_idx" ON "suggestion_analyses"("created_at");
