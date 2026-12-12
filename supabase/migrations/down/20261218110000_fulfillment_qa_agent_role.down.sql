-- Reverses 20261218110000_fulfillment_qa_agent_role.
UPDATE public.fulfillment_agents SET role = 'maker' WHERE agent_key = 'spearlance-agent-qa';
