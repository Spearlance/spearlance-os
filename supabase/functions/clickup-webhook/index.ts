// ClickUp webhook receiver (Phase 3).
//
// ClickUp cannot send a Supabase token, so this function checks the delivery
// itself: X-Signature must be the HMAC-SHA256 of the raw body under
// CLICKUP_WEBHOOK_SECRET. Without that secret every delivery is refused.
// Each event is recorded once. The task's status is then read back from
// ClickUp (the event's own contents are not trusted) and cached for display.
// A webhook never changes a task's work state.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.75.0";
import { createClickUpHttp, parseClickUpEvent, verifyClickUpSignature } from "../_shared/fulfillment/outboxWorker.ts";

const MAX_BODY = 256 * 1024;

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });

  const secret = Deno.env.get("CLICKUP_WEBHOOK_SECRET") ?? "";
  if (!secret) return reply(503, { ok: false, error: "Webhook is not configured." });

  const raw = await req.text();
  if (raw.length > MAX_BODY) return reply(413, { ok: false });
  if (!(await verifyClickUpSignature(secret, raw, req.headers.get("X-Signature")))) {
    return reply(401, { ok: false, error: "Bad signature." });
  }

  const event = parseClickUpEvent(raw);
  if (!event) return reply(400, { ok: false, error: "Unrecognised event." });

  const service = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: isNew, error } = await service.rpc("fulfillment_clickup_event", {
    _event_key: event.eventKey, _webhook_id: event.webhookId, _event: event.event, _task_id: event.taskId,
  });
  if (error) {
    console.error("[clickup-webhook] record:", error);
    return reply(500, { ok: false });
  }
  if (isNew !== true) return reply(200, { ok: true, replay: true });

  const token = Deno.env.get("CLICKUP_API_TOKEN");
  if (event.taskId && token) {
    try {
      const task = await createClickUpHttp(token, fetch, { timeoutMs: 8000 }).getTask(event.taskId);
      await service.rpc("fulfillment_cache_task_status", {
        _clickup_task_id: task.id, _status: task.status, _status_type: task.statusType, _event_key: event.eventKey,
      });
    } catch (e) {
      // The event is recorded; the status can be refreshed later.
      console.error("[clickup-webhook] status read:", e instanceof Error ? e.message : e);
    }
  }
  return reply(200, { ok: true, replay: false });
});
