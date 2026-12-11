// Fulfillment outbox worker (Phase 3).
//
// Sends queued task creations, edits, assignments, comments and closes to
// ClickUp, and (with { "read_back": true }) reads status, assignees, due date
// and comments back. Run on demand by an admin, or by the database schedule
// (pg_cron job fulfillment-worker-run), which signs in with the service role key
// held in Vault. Without CLICKUP_API_TOKEN nothing is sent and rows wait.
// The service role key is used here only to claim and settle outbox rows. It is
// never exposed to agents, and this function accepts admins and the schedule only.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.75.0";
import { FulfillmentError, environmentRef, resolveCaller } from "../_shared/fulfillment/core.ts";
import { createClickUpHttp, processOutbox, readBackTasks, type ClaimedRow, type OutboxStore, type ReadbackStore } from "../_shared/fulfillment/outboxWorker.ts";

/**
 * True when the bearer token is a service role key for this project (the schedule).
 * The key held in Vault is not always the same string as this function's own key,
 * so the token is proven by use: it must carry the service_role claim and be accepted
 * by the database for a function only service_role may run (a status update that
 * matches no task, so nothing changes).
 */
async function isSchedule(req: Request): Promise<boolean> {
  const given = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const parts = given.split(".");
  if (parts.length !== 3) return false;
  try {
    const claims = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (claims?.role !== "service_role") return false;
  } catch {
    return false;
  }
  const probe = createClient(Deno.env.get("SUPABASE_URL") ?? "", given, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await probe.rpc("fulfillment_cache_task_status", {
    _clickup_task_id: "schedule-auth-probe", _status: "", _status_type: "", _event_key: null,
  });
  return !error;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const meta = { request_id: crypto.randomUUID(), environment: environmentRef() };
  try {
    if (!(await isSchedule(req))) {
      const caller = await resolveCaller(req);
      if (caller.role !== "admin") throw new FulfillmentError("FORBIDDEN", "Only an admin can run the worker.");
    }

    let limit = 10;
    let readBack = false;
    let readBackTaskId: string | undefined;
    try {
      const body = await req.json();
      if (Number.isInteger(body?.limit) && body.limit >= 1 && body.limit <= 50) limit = body.limit;
      readBack = body?.read_back === true;
      if (typeof body?.task_id === "string" && /^[0-9a-f-]{36}$/i.test(body.task_id)) readBackTaskId = body.task_id;
    } catch { /* empty body is fine */ }

    const service = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const store: OutboxStore = {
      async claim(n) {
        const { data, error } = await service.rpc("fulfillment_outbox_claim", { _limit: n });
        if (error) throw error;
        return (data ?? []) as ClaimedRow[];
      },
      async settle(id, outcome, fields) {
        const { data, error } = await service.rpc("fulfillment_outbox_settle", {
          _outbox_id: id,
          _outcome: outcome,
          _clickup_task_id: fields?.clickupTaskId ?? null,
          _clickup_task_url: fields?.clickupTaskUrl ?? null,
          _error: fields?.error ?? null,
          _retry_after_seconds: fields?.retryAfterSeconds ?? null,
        });
        if (error) throw error;
        return String(data);
      },
    };

    const token = Deno.env.get("CLICKUP_API_TOKEN");
    const clickup = token ? createClickUpHttp(token, fetch) : null;
    const out = await processOutbox(store, clickup, { limit });

    let read_back: unknown = null;
    if (readBack) {
      const readStore: ReadbackStore = {
        async due(n, taskRefId) {
          const { data, error } = await service.rpc("fulfillment_tasks_to_refresh", { _limit: n, _task_ref_id: taskRefId ?? null });
          if (error) throw error;
          return (data ?? []) as Array<{ task_ref_id: string; clickup_task_id: string }>;
        },
        async save(taskRefId, state) {
          const { data, error } = await service.rpc("fulfillment_task_readback", {
            _task_ref_id: taskRefId,
            _status: state.status,
            _status_type: state.statusType,
            _assignee_ids: state.assigneeIds,
            _due_date: state.dueDate,
            _comments: state.comments,
          });
          if (error) throw error;
          return { new_comments: Number((data as { new_comments?: number } | null)?.new_comments ?? 0) };
        },
      };
      read_back = await readBackTasks(readStore, clickup, { limit, taskRefId: readBackTaskId });
    }
    return json(200, { ok: true, data: { clickup_connected: clickup !== null, ...out, read_back }, meta });
  } catch (e) {
    if (e instanceof FulfillmentError) return json(e.status, { ok: false, error: { code: e.code, message: e.message }, meta });
    console.error("[fulfillment-worker] unexpected:", e);
    return json(500, { ok: false, error: { code: "INTERNAL", message: "Unexpected error." }, meta });
  }
});
