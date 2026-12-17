-- Disposable test rollback only. Stop the relay first. This discards the
-- permission history. Keep the audit trail and roll forward on live systems.
-- Run before rolling back 20261226120000_eve_session_scope.sql.
BEGIN;
DROP FUNCTION public.eve_check_scope(uuid,text,text,boolean);
ALTER FUNCTION eve_private.eve_check_scope(uuid,text,text,boolean) SET SCHEMA public;
REVOKE ALL ON FUNCTION public.eve_check_scope(uuid,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eve_check_scope(uuid,text,text,boolean) TO service_role;
DROP FUNCTION public.eve_save_permissions(text,text,jsonb);
DROP FUNCTION public.eve_permission_settings(text);
DROP FUNCTION eve_private.permission_snapshot(text);
DROP FUNCTION eve_private.permission_defaults();
DROP TABLE eve_private.permission_revisions;
COMMIT;
