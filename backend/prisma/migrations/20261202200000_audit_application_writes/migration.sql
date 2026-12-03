ALTER TYPE "audit_action" ADD VALUE 'creacion_producto';
ALTER TYPE "audit_action" ADD VALUE 'edicion_producto';
ALTER TYPE "audit_action" ADD VALUE 'entrada_mercaderia';
ALTER TYPE "audit_action" ADD VALUE 'apertura_caja';
ALTER TYPE "audit_action" ADD VALUE 'registro_venta';
ALTER TYPE "audit_action" ADD VALUE 'abono_fiado';
ALTER TYPE "audit_action" ADD VALUE 'inicio_sesion';
ALTER TYPE "audit_action" ADD VALUE 'renovacion_sesion';
ALTER TYPE "audit_action" ADD VALUE 'invalidacion_sesion';
ALTER TYPE "audit_action" ADD VALUE 'cierre_sesion';

ALTER TABLE "audit_logs"
  ADD COLUMN "target_key" TEXT,
  ADD COLUMN "operation" TEXT,
  ADD COLUMN "changes" JSONB,
  ADD COLUMN "transaction_id" TEXT;

CREATE INDEX "audit_logs_action_target_table_idx" ON "audit_logs" ("action", "target_table");
CREATE INDEX "audit_logs_transaction_id_idx" ON "audit_logs" ("transaction_id");

CREATE FUNCTION audit_application_write() RETURNS trigger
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

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'users', 'auth_sessions', 'categories', 'products', 'stock_movements',
    'sales', 'sale_details', 'payments', 'credit_customers', 'credit_charges',
    'credit_payments', 'replenishment_suggestions'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER audit_application_write AFTER INSERT OR UPDATE OR DELETE ON %I
       FOR EACH ROW EXECUTE FUNCTION audit_application_write()', table_name
    );
  END LOOP;
END;
$$;

-- El cierre de caja todavía se simula.
CREATE TRIGGER audit_application_write AFTER INSERT ON "cash_register_sessions"
FOR EACH ROW EXECUTE FUNCTION audit_application_write();
