-- Disposable preview rollback. Disable the app relay and drain all in-flight
-- sessions first. This restores the old, permissive history RPCs. Do not use in
-- a live incident: keep the new policies, disable chat and roll forward instead.
-- Conversation and message rows remain. The binding marker is removed so a
-- future reapply quarantines ALL prior app sessions, including preview ones.
BEGIN;
DROP TRIGGER eve_fixed_widget_owner ON public.chat_conversations;
DROP TRIGGER eve_fixed_widget_conversation ON public.chat_messages;
DROP FUNCTION eve_private.reject_widget_move();
DROP FUNCTION public.eve_recall_history(uuid,text,text,text);
DROP FUNCTION public.eve_check_scope(uuid,text,text,boolean);
DROP FUNCTION public.eve_list_my_sessions(text);
DROP FUNCTION public.eve_saved_messages(text,text,integer);
DROP FUNCTION public.eve_decide_feedback(text,uuid,text);
DROP FUNCTION public.fulfillment_record_agent_conversation(text,text,text,uuid,text,text);
DROP FUNCTION public.fulfillment_propose_agent_feedback(text,text,text,uuid,text);
DROP FUNCTION public.fulfillment_list_agent_conversations(text,integer);
DROP FUNCTION public.fulfillment_search_agent_messages(text,uuid,integer);
DROP FUNCTION public.fulfillment_agent_session_access(text);
DROP FUNCTION public.ff_agent_conversation_visible(public.agent_conversations,text);
ALTER FUNCTION eve_private.fulfillment_record_agent_conversation(text,text,text,uuid,text,text) SET SCHEMA public;
ALTER FUNCTION eve_private.fulfillment_propose_agent_feedback(text,text,text,uuid,text) SET SCHEMA public;
ALTER FUNCTION eve_private.fulfillment_list_agent_conversations(text,integer) SET SCHEMA public;
ALTER FUNCTION eve_private.fulfillment_search_agent_messages(text,uuid,integer) SET SCHEMA public;
ALTER FUNCTION eve_private.fulfillment_agent_session_access(text) SET SCHEMA public;
ALTER FUNCTION eve_private.ff_agent_conversation_visible(public.agent_conversations,text) SET SCHEMA public;
GRANT EXECUTE ON FUNCTION public.fulfillment_record_agent_conversation(text,text,text,uuid,text,text),
  public.fulfillment_propose_agent_feedback(text,text,text,uuid,text),
  public.fulfillment_list_agent_conversations(text,integer),
  public.fulfillment_search_agent_messages(text,uuid,integer),
  public.fulfillment_agent_session_access(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ff_agent_conversation_visible(public.agent_conversations,text) TO service_role;
DROP FUNCTION eve_private.bound(public.agent_conversations);
DROP FUNCTION eve_private.scope_of(public.agent_conversations);
DROP FUNCTION eve_private.context(uuid,text);
DROP FUNCTION eve_private.agent_key();
DROP SCHEMA eve_private;
ALTER TABLE public.agent_conversations DROP COLUMN app_scope;
COMMIT;
