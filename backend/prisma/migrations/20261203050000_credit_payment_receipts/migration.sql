-- Recibos de abono de fiado.
-- 1. Los abonos ya no se borran al eliminar al cliente (RN-46): se quedan sin
--    nombre (customer_id = NULL) para conservar el recibo y el cuadre de caja.
-- 2. Se guardan el saldo antes y después del abono, para el recibo.
-- 3. Pagos con tarjeta: solo los últimos 4 dígitos y el titular.

ALTER TABLE "credit_payments" ALTER COLUMN "customer_id" DROP NOT NULL;

ALTER TABLE "credit_payments" DROP CONSTRAINT "credit_payments_customer_id_fkey";
ALTER TABLE "credit_payments" ADD CONSTRAINT "credit_payments_customer_id_fkey"
  FOREIGN KEY ("customer_id") REFERENCES "credit_customers"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "credit_payments"
  ADD COLUMN "balance_before" DECIMAL(10,2),
  ADD COLUMN "balance_after" DECIMAL(10,2),
  ADD COLUMN "card_last4" VARCHAR(4),
  ADD COLUMN "card_holder" VARCHAR(80);

-- La auditoría no debe copiar los datos de la tarjeta, igual que en "payments".
CREATE OR REPLACE FUNCTION audit_application_write() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  context JSONB := NULLIF(current_setting('app.audit_context', true), '')::JSONB;
  action "audit_action";
  actor_id INTEGER;
  old_row JSONB;
  new_row JSONB;
  row_key JSONB;
  details TEXT;
  excluded_columns TEXT[];
BEGIN
  -- El contexto pertenece a la transacción iniciada por una acción de la API.
  IF context IS NULL THEN
    RETURN NULL;
  END IF;

  IF TG_OP <> 'INSERT' THEN
    old_row := to_jsonb(OLD);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    new_row := to_jsonb(NEW);
  END IF;
  IF old_row IS NOT DISTINCT FROM new_row THEN
    RETURN NULL;
  END IF;

  row_key := COALESCE(new_row, old_row) -> 'id';
  actor_id := (context ->> 'userId')::INTEGER;
  -- En el logout, el usuario se identifica a partir de la sesión revocada.
  IF TG_TABLE_NAME = 'auth_sessions' THEN
    actor_id := COALESCE(actor_id, (COALESCE(new_row, old_row) ->> 'user_id')::INTEGER);
  END IF;

  action := (context ->> 'action')::"audit_action";
  IF action = 'edicion_producto' AND TG_TABLE_NAME = 'products'
     AND old_row -> 'sale_price' IS DISTINCT FROM new_row -> 'sale_price' THEN
    action := 'cambio_precio';
  END IF;

  IF (action = 'eliminacion_fiado' AND TG_TABLE_NAME = 'credit_customers')
     OR (action = 'anulacion_venta' AND TG_TABLE_NAME = 'sales') THEN
    details := context ->> 'details';
  END IF;

  excluded_columns := CASE TG_TABLE_NAME
    WHEN 'users' THEN ARRAY['password_hash']
    WHEN 'auth_sessions' THEN ARRAY['token_hash']
    WHEN 'payments' THEN ARRAY['card_last4', 'card_holder']
    WHEN 'credit_payments' THEN ARRAY['card_last4', 'card_holder']
    WHEN 'credit_customers' THEN ARRAY['alias_name']
    ELSE ARRAY[]::TEXT[]
  END;

  INSERT INTO "audit_logs" (
    "user_id", "action", "target_table", "target_id", "target_key",
    "operation", "changes", "transaction_id", "details"
  ) VALUES (
    actor_id, action, TG_TABLE_NAME,
    CASE WHEN jsonb_typeof(row_key) = 'number' THEN row_key::INTEGER END,
    CASE WHEN jsonb_typeof(row_key) = 'string' THEN row_key #>> '{}' END,
    TG_OP, jsonb_build_object('before', old_row - excluded_columns, 'after', new_row - excluded_columns),
    pg_current_xact_id()::TEXT, details
  );

  RETURN NULL;
END;
$$;