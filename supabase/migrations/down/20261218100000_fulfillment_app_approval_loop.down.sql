-- Reverses 20261218100000_fulfillment_app_approval_loop.
-- After this, re-run 20261217100000 to restore fulfillment_write_app_record, and
-- restore fulfillment_decide_approval and fulfillment_record_qa_result from the
-- migration that first defined them. Dropping the columns discards stored
-- approval payloads and agent roles.
DROP FUNCTION IF EXISTS public.fulfillment_request_app_approval(uuid, text, jsonb, uuid, uuid, integer);
DROP FUNCTION IF EXISTS public.ff_app_write(text, uuid, jsonb, uuid, uuid, boolean);
DROP FUNCTION IF EXISTS public.ff_app_write_rules_v2();
DROP FUNCTION IF EXISTS public.ff_app_approved_rules();
DROP FUNCTION IF EXISTS public.ff_agent_role();
ALTER TABLE public.approval_records DROP COLUMN IF EXISTS payload, DROP COLUMN IF EXISTS executed_at, DROP COLUMN IF EXISTS execution;
ALTER TABLE public.fulfillment_agents DROP CONSTRAINT IF EXISTS fulfillment_agents_role, DROP COLUMN IF EXISTS role;
