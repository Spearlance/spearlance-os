import type { SupabaseClient } from "@supabase/supabase-js";

import { initialSettings, type PulseReport, type Settings } from "./model";

// The pilot migration ships ahead of regenerated schema types. These queries use
// the normal session and admin RLS. There is deliberately no delivery API.
async function clientDb(): Promise<SupabaseClient> {
  return (await import("@/integrations/supabase/client")).supabase;
}
export interface Access {
  id: string;
  kind: "report" | "request";
  created_at: string;
  expires_at: string | null;
  answer: string | null;
  answered_at: string | null;
  question: string | null;
  assignee: string | null;
  draft: string | null;
}
export async function loadWorkspace(client: string) {
  const db = await clientDb();
  const { data, error } = await db.from("pulse_workspaces").select("settings,revision").eq("client_id", client).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return { settings: { ...initialSettings, ...data.settings } as Settings, revision: Number(data.revision) };
}

export async function saveWorkspace(client: string, revision: number, settings: Settings) {
  const db = await clientDb();
  const { data, error } = await db.from("pulse_workspaces").update({ settings, revision: revision + 1 })
    .eq("client_id", client).eq("revision", revision).select("revision").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("STALE");
  return Number(data.revision);
}

export async function loadAccess(client: string) {
  const db = await clientDb();
  const { data, error } = await db.from("pulse_links")
    .select("id,kind,created_at,expires_at,answer,answered_at,question:snapshot->>question,assignee:snapshot->>assignee,draft:snapshot->>draft")
    .eq("client_id", client).eq("revoked", false).order("created_at", { ascending: false });
  if (error) throw error;
  return data as Access[];
}

async function credential() {
  const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return { token, hash: hex(new Uint8Array(digest)) };
}

export async function saveReport(client: string, report: PulseReport, id?: string, rotate = false) {
  const db = await clientDb();
  const key = !id || rotate ? await credential() : null;
  if (id) {
    const { data, error } = await db.rpc("pulse_replace_report", { _client: client, _id: id, _snapshot: report, _hash: key?.hash ?? null });
    if (error || data !== true) throw new Error("Could not update link");
  } else {
    const { error } = await db.from("pulse_links").insert({ client_id: client, kind: "report", token_hash: key.hash, snapshot: report });
    if (error) throw error;
  }
  return key ? location.origin + "/pulse/view#" + key.token : null;
}

export async function issueRequest(client: string, name: string, draft: string, question: string, assignee: string) {
  const db = await clientDb();
  const { token, hash } = await credential();
  if (!question.trim() || !assignee.trim() || question.length > 500) throw new Error("Invalid question");
  const { error } = await db.from("pulse_links").insert({
    client_id: client, kind: "request", token_hash: hash, snapshot: { name, draft, question, assignee },
    expires_at: new Date(Date.now() + 7 * 86400000 - 60000).toISOString(),
  });
  if (error) throw error;
  return location.origin + "/pulse/reply#" + token;
}

export async function revoke(client: string, id: string) {
  const db = await clientDb();
  const { error } = await db.from("pulse_links").update({ revoked: true }).eq("client_id", client).eq("id", id)
    .is("answered_at", null).select("id").single();
  if (error) throw error;
}
