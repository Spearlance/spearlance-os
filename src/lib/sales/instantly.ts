import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

const pilot = z.object({
  campaign_id: z.string().uuid(), name: z.string(), snapshot_at: z.string(), tested_at: z.string().nullable(),
  accepting: z.boolean(), status_code: z.number().int(), daily_limit: z.number().int().positive(),
  sender_count: z.number().int().nonnegative(), lead_count: z.number().int().nonnegative(),
  template_subject: z.string(), template_body: z.string(),
});
const candidates = z.array(z.object({
  position: z.number(), disposition: z.enum(["Research", "Hold", "Watch", "Set aside"]),
  next_check: z.string(),
  sales_prospects: z.object({ company: z.string(), market: z.string(), domain: z.string(),
    stage: z.string(), expert: z.string(), opportunity: z.string(), checked_on: z.string() }),
}));
const events = z.array(z.object({ event_type: z.string(), occurred_at: z.string(), received_at: z.string() }));

export type PilotState = {
  binding: z.infer<typeof pilot>;
  practices: z.infer<typeof candidates>;
  recent: z.infer<typeof events>;
  count: number;
};

// A manual refresh reads the latest Supabase records. No browser access to Instantly credentials.
export async function readPilot(): Promise<PilotState> {
  const { supabase } = await import("@/integrations/supabase/client");
  const db = supabase as unknown as SupabaseClient;
  const config = await db.from("sales_instantly_pilot")
    .select("campaign_id,name,snapshot_at,tested_at,accepting,status_code,daily_limit,sender_count,lead_count,template_subject,template_body")
    .single();
  if (config.error) throw new Error("Pilot unavailable");
  const binding = pilot.parse(config.data);
  const [rows, activity] = await Promise.all([
    db.from("sales_instantly_candidates")
      .select("position,disposition,next_check,sales_prospects!inner(company,market,domain,stage,expert,opportunity,checked_on)")
      .eq("campaign_id", binding.campaign_id).order("position"),
    db.from("sales_instantly_events").select("event_type,occurred_at,received_at", { count: "exact" })
      .eq("campaign_id", binding.campaign_id).order("received_at", { ascending: false }).limit(10),
  ]);
  if (rows.error || activity.error || activity.count == null) throw new Error("Incomplete pilot data");
  return { binding, practices: candidates.parse(rows.data), recent: events.parse(activity.data), count: activity.count };
}
