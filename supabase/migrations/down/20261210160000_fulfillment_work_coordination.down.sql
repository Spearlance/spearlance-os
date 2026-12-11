-- Down for 20261210160000_fulfillment_work_coordination.sql.
--
-- Removes the Phase 3 tables, functions and policies, and puts the three
-- Phase 1/2 objects it changed back as they were. Task references, receipts,
-- QA results, approvals and agent registrations are lost: export first.
-- Agent sign-in accounts in auth.users are not deleted; remove them by hand.
-- Afterwards: delete from supabase_migrations.schema_migrations where version = '20261210160000';

DROP FUNCTION IF EXISTS public.fulfillment_check_approval(uuid, text, text, jsonb);
DROP FUNCTION IF EXISTS public.fulfillment_decide_approval(uuid, boolean, text);
DROP FUNCTION IF EXISTS public.fulfillment_request_approval(uuid, text, text, jsonb, integer);
DROP FUNCTION IF EXISTS public.fulfillment_record_qa_result(uuid, boolean, text, jsonb);
DROP FUNCTION IF EXISTS public.fulfillment_submit_for_qa(uuid, uuid);
DROP FUNCTION IF EXISTS public.fulfillment_record_execution(uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb);
DROP FUNCTION IF EXISTS public.fulfillment_create_task(uuid, text, text, text, text, text, text, uuid, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_cache_task_status(text, text, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_clickup_event(text, text, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_outbox_settle(uuid, text, text, text, text, integer);
DROP FUNCTION IF EXISTS public.fulfillment_outbox_claim(integer);
DROP FUNCTION IF EXISTS public.ff_has_valid_approval(uuid, text);
DROP FUNCTION IF EXISTS public.ff_complete_task(public.fulfillment_task_refs);
DROP FUNCTION IF EXISTS public.ff_task_for_caller(uuid, boolean);
DROP FUNCTION IF EXISTS public.ff_fail(text, text);

DROP TABLE IF EXISTS public.clickup_webhook_events;
DROP TABLE IF EXISTS public.approval_records;
DROP TABLE IF EXISTS public.fulfillment_qa_requests;
DROP TABLE IF EXISTS public.execution_receipts;
DROP TABLE IF EXISTS public.fulfillment_outbox;
DROP TABLE IF EXISTS public.fulfillment_task_refs;
DROP TABLE IF EXISTS public.client_clickup_lists;
DROP FUNCTION IF EXISTS public.client_clickup_lists_guard();

DROP POLICY IF EXISTS "Fulfillment agents can read assigned client pages" ON public.website_pages;
DROP POLICY IF EXISTS "Fulfillment agents can read assigned client services" ON public.services;
DROP FUNCTION IF EXISTS public.fulfillment_list_clients();

-- Back to the Phase 1 and Phase 2 definitions.
DROP POLICY IF EXISTS "Fulfillment staff can read the module catalogue" ON public.fulfillment_modules;
CREATE POLICY "Fulfillment staff can read the module catalogue"
  ON public.fulfillment_modules FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'fmm'::public.app_role));
DROP POLICY IF EXISTS "Fulfillment staff can read buyer journey stages" ON public.buyer_journey_stages;
CREATE POLICY "Fulfillment staff can read buyer journey stages"
  ON public.buyer_journey_stages FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'fmm'::public.app_role));

CREATE OR REPLACE FUNCTION public.can_access_fulfillment(_user_id uuid, _client_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT _user_id IS NOT NULL
     AND (
       public.has_role(_user_id, 'admin'::public.app_role)
       OR (
         public.has_role(_user_id, 'fmm'::public.app_role)
         AND EXISTS (
           SELECT 1 FROM public.profiles p
           WHERE p.id = _user_id AND _client_id = ANY (p.associated_client_ids)
         )
       )
     );
$$;
COMMENT ON FUNCTION public.can_access_fulfillment(uuid, uuid) IS
  'True for admins, and for FMMs assigned to the client. Web designers and client users are excluded.';

DROP FUNCTION IF EXISTS public.fulfillment_agent_client_ids();
DROP FUNCTION IF EXISTS public.fulfillment_caller_kind();
DROP TABLE IF EXISTS public.fulfillment_agent_clients;
DROP TABLE IF EXISTS public.fulfillment_agents;
