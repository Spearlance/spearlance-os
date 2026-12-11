-- Removes agent memory. This deletes every recorded conversation, message and
-- feedback row: export first if any of it is wanted.
DROP FUNCTION IF EXISTS public.fulfillment_list_agent_feedback(uuid, text, integer, boolean, boolean);
DROP FUNCTION IF EXISTS public.fulfillment_decide_agent_feedback(uuid, text, text);
DROP FUNCTION IF EXISTS public.fulfillment_propose_agent_feedback(text, text, text, uuid, text);
DROP FUNCTION IF EXISTS public.fulfillment_search_agent_messages(text, uuid, integer);
DROP FUNCTION IF EXISTS public.fulfillment_agent_session_access(text);
DROP FUNCTION IF EXISTS public.fulfillment_get_agent_conversation(text, integer, integer);
DROP FUNCTION IF EXISTS public.fulfillment_list_agent_conversations(text, integer);
DROP FUNCTION IF EXISTS public.fulfillment_append_agent_messages(text, jsonb);
DROP FUNCTION IF EXISTS public.fulfillment_record_agent_conversation(text, text, text, uuid, text, text);
DROP FUNCTION IF EXISTS public.ff_agent_feedback_json(public.agent_feedback);
DROP FUNCTION IF EXISTS public.ff_agent_conversation_json(public.agent_conversations);
DROP FUNCTION IF EXISTS public.ff_agent_conversation_visible(public.agent_conversations, text);
DROP FUNCTION IF EXISTS public.ff_agent_memory_caller();
DROP TABLE IF EXISTS public.agent_feedback;
DROP TABLE IF EXISTS public.agent_messages;
DROP TABLE IF EXISTS public.agent_conversations;
DROP FUNCTION IF EXISTS public.ff_agent_messages_append_only();
