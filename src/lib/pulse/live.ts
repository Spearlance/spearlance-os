import { fetchFulfillment } from "@/hooks/useFulfillmentModules";
import { supabase } from "@/integrations/supabase/client";
import { readMetrics } from "./liveMetrics";
import { readVisibility } from "./liveVisibility";
import { buildReport, initialSettings } from "./model";
import { fetchPulseSources } from "./sources";

// Admin preview only. There is no per-client Pulse workspace to create.
// Every refresh rechecks the account and effective services using the current session.
export async function fetchLivePulse(id: string, now = new Date()) {
  if (!id) return null;
  const { data: client, error } = await supabase.from("clients")
    .select("id,name,status,access_locked,timezone").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!client || client.id !== id || client.status !== "active" || client.access_locked) return null;
  const { modules } = await fetchFulfillment(id);
  const enabled = new Set(modules.filter(m => m.entitled && m.key !== "google_ads").map(m => m.key));
  const [{ data, unavailable }, { metrics, insights }, visibility] = await Promise.all([
    fetchPulseSources(id, { enabled, now }),
    readMetrics(id, client.timezone, enabled, now),
    enabled.has("ai_visibility") ? readVisibility(id, now) : undefined,
  ]);

  if (!enabled.size) insights.missing.push("Activate the client’s services in SpearlanceOS to start populating Pulse");
  if (enabled.has("authority") && !data.authority.length) insights.missing.push("Business Authority Map sources");
  if (enabled.has("aeo") && !data.questions.length) insights.missing.push("Active buyer questions");
  if (enabled.has("local_seo") && !data.ranks.some(r => r.channel === "Maps")) insights.missing.push("Complete local ranking grids");
  if (enabled.has("ai_visibility")) insights.missing.push("AI crawler requests from server logs");
  if (visibility) {
    insights.platforms = visibility.platforms;
    insights.referrals = visibility.referrals;
    insights.missing.push(...visibility.missing);
  }
  insights.missing.push(...unavailable.map(name => name + " could not be loaded"));
  return {
    report: buildReport(client.name, { ...data, metrics, ai: visibility?.ai }, initialSettings, now),
    insights,
  };
}
