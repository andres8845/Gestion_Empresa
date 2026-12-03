BEGIN;

DROP TRIGGER "audit_application_write" ON "auth_sessions";

CREATE TRIGGER "audit_application_write"
AFTER INSERT OR DELETE ON "auth_sessions"
FOR EACH ROW
WHEN ((NULLIF(current_setting('app.audit_context', true), '')::JSONB ->> 'action')
  IN ('inicio_sesion', 'cierre_sesion'))
EXECUTE FUNCTION audit_application_write();

COMMIT;
