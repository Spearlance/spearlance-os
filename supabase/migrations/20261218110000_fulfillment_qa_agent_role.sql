-- The hosted QA agent account checks work; it does not do it. Since 20261218100000
-- only an agent whose role is 'verifier' records a QA result, and a verifier
-- cannot write app records or request approvals. The role defaults to 'maker', so
-- name the QA account here. No effect where the account does not exist (Dev uses
-- synthetic accounts, set by hand).
UPDATE public.fulfillment_agents SET role = 'verifier'
 WHERE agent_key = 'spearlance-agent-qa' AND role <> 'verifier';
