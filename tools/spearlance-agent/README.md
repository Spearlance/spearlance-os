# Spearlance agent

For admins the Eve panel and /agent share one React workspace, one session and the Supabase agent-chat relay. Expand and minimize preserve drafts, streams and pending decisions. Closing the panel keeps a pending turn attached until it settles. Reopening a detached view rechecks the allowed session list. The local draft is never persisted. Review and isolated testing only.

The existing customer assistant stays available to non-admin users. Launch Pad keeps its onboarding handler. Neither gains access to Eve. Admins can open their own unexpired, unarchived messages for the selected client in Previous assistant chats. This view is read-only and never feeds the model. The offer starter asks Eve for a guided draft, without the earlier assistant’s save controls.

Eve coordinates staff requests and delegates content and independent QA. Fulfillment reads and writes still use the existing Supabase service. Linked tasks alone cannot establish current ClickUp coverage. No new permissions, paid calls, schedules or task mirrors are introduced by the panel change.

## Account contract

The page submits a client UUID or an explicit agency choice on every request. The relay authenticates the user, verifies the current role, assignment, client and effective modules, and binds the exact upstream session to that identity. A client chat cannot turn into an agency chat. Existing app sessions without a binding remain stored and unavailable to the new chat. Do not infer a binding from text.

The hosted channel accepts only authenticated relay requests for the matching deployment. It creates a distinct principal per user and account. The memory provider waits for the initial claim, reads approved feedback through each role's own Fulfillment key and checks access before capture. The native Eve stream provides replay. Only the owner’s orchestrator can request excerpts for another conversation in the same client account. The list uses a short first-message preview when no title was recorded. See [HARNESS.md](HARNESS.md) for the memory contract, installed procedures and review prompts.

The connection policy checks client arguments, including module-specific app areas. Indirect tasks, receipts and QA targets are resolved by the relay before dispatch. Duda tools check the same session and verify the site's active mapping. The agent can write drafts when the operation and its own role allow it. Approval requests can have external effects upon a human decision. Agency comparisons are read only. Enabled modules do not establish contract scope.

## Local verification

Use the root lockfile and the agent lockfile. Root UI tests use Node 24. Agent build and runtime tests use Node 26. The disposable database tests also require @electric-sql/pglite 0.6.3 installed transiently at the root. No hosted API keys or .env files are needed.

From the repository root run

    npm ci --legacy-peer-deps
    npm install --no-save --package-lock=false --legacy-peer-deps @electric-sql/pglite@0.6.3
    npm test -- src/lib/agentChat/__tests__ src/components/chatbot/clientScope.test.tsx src/components/agent/PreviousChats.test.tsx
    node --test supabase/functions/agent-chat/tests/relay.test.mjs supabase/functions/chat-assistant/tests/context.test.mjs supabase/tests/eve-session-scope.mjs supabase/tests/eve-prior-history.mjs

Then in tools/spearlance-agent run

    npm ci
    npm run test:harness

The smoke test builds a disposable copy, uses a scripted model and loopback-only endpoints, and restarts the server. It exercises the actual transport, Edge entry point and PostgreSQL functions, with simulated auth, grants, network clients and provider data. It does not validate hosted routing or model judgment. The old standalone plumbing_test.mjs and chat.ps1 bearer-only flows no longer authenticate. Do not restore the shared fallback.

## Coordinated review and rollback

1. Use an isolated Dev project or disposable copy. Read AGENTS.md. Verify grants, the agent identity, effective modules, the app role, and two synthetic clients. The migration pins one orchestrator key. Dev must explicitly pin its own identity in the isolated database as illustrated in the database test. Never substitute a Dev identity in production.
2. Disable ingress and drain work. Apply 20261226120000_eve_session_scope.sql followed by 20261227120000_eve_permissions.sql and inspect grants and RPCs. Check that only human admins can save settings. Check PostgREST schema reload, generated types and widget joins. Do not apply unrelated pending migrations. Existing threads are never relabeled.
3. Use a matched agent and relay with fresh environment-specific credentials. Keep provider keys absent or mocked. A preview must point only to Dev. Keep TASK_TOOLS and DUDA_EDITING off. Only enable TASK_TOOLS=on in a disposable test with a simulated ClickUp destination. Even when enabled in Dev, writes need an explicitly listed synthetic DUDA_WRITE_SITES entry. Do not test against live sites, ClickUp, paid providers, client communications or schedulers.
4. Check that only the relay holds the service key. Pair EVE_AGENT_URL with that environment's agent and EVE_AGENT_BEARER with its POC_BEARER. Check both agent-chat/check and agent-chat/recall using only synthetic records. Confirm that an ordinary user cannot call either callback. Reject direct unscoped channel traffic. Test current and stale UI versions, prior sessions, replies, reconnect, approval ownership, missing grants and background work, including a revocation during streaming. The widget and relay require their matching frontend. No mixed-version rollout.
5. Do not promote without review. Existing open streams are checked at request time. Switching accounts stops listening, not any work already accepted by the original session. Check for outstanding work before disabling entry. Verify access again at execution, including any external approval worker. Measure callback time, failures, storage, provider use and real answer quality in a separately authorized pilot.

To stop a rollout, suspend chat ingress, disable provider actions, drain or account for running work, retain the restrictive database checks and preserve records. Roll forward with a compatible fix. For a disposable test database only, use the matching files in supabase/rollback after shutdown, permissions first and session scope last. The session rollback restores the older RPC behavior and removes the binding marker. A reapply will isolate all earlier app sessions. Closing an unmerged draft requires no production rollback.
