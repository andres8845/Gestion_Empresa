ALTER TYPE "audit_action" ADD VALUE 'cierre_caja';

CREATE TRIGGER audit_cash_closing
AFTER UPDATE ON "cash_register_sessions"
FOR EACH ROW
WHEN (OLD.status = 'abierta' AND NEW.status = 'cerrada')
EXECUTE FUNCTION audit_application_write();
