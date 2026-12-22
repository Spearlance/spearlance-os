import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { normalizeDomain } from "./discovery";
import { assess, instantlyCsv } from "./prospect";
import type { SalesRow, Stage, Prospect } from "./types";

// Keep this migration isolated from the large generated client schema until
// types are regenerated. Reuse the app's authenticated client and its RLS.
type Version = Pick<SalesRow, "id" | "updated_at">;
type SalesSchema = {
  public: {
    Tables: {
      sales_prospects: {
        Row: SalesRow & { created_at: string };
        Insert: Prospect;
        Update: Partial<Prospect>;
        Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: {
      claim_sales_export: { Args: { batch: Version[] }; Returns: number };
    };
  };
};
const db = supabase as unknown as SupabaseClient<SalesSchema>;

function check(error: { code: string; message: string } | null) {
  if (!error) return;
  if (error.code === "23505") throw new Error("That domain or email is already on file. Check suppressed records too.");
  if (error.code === "PGRST116") throw new Error("This record changed. Reload before continuing.");
  if (error.code === "23514") throw new Error("Check the domain, search measurements and review fields.");
  if (error.code === "P0001") throw new Error(error.message);
  throw new Error("Could not access Sales. Check your connection, administrator access and rollout settings.");
}

export async function loadQueue(): Promise<SalesRow[]> {
  const rows: SalesRow[] = [];
  // Keyset paging keeps the export and suppression list intact past the REST row cap.
  for (;;) {
    let request = db.from("sales_prospects").select("*").order("id").limit(500);
    if (rows.length) request = request.gt("id", rows[rows.length - 1].id);
    const { data, error } = await request;
    check(error);
    if (!data?.length) return rows;
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}

export function normalized(p: Prospect): Prospect {
  return {
    ...p, domain: normalizeDomain(p.domain), company: p.company.trim(),
    email: p.email.toLowerCase().trim(), maps: p.maps.replace(/\s*,\s*/g, ",").trim().toUpperCase(),
    report_url: p.report_url.trim(), expert_url: p.expert_url.trim(),
  };
}

export async function saveResearch(input: Prospect, previous?: SalesRow) {
  const prospect = normalized(input);
  if (!prospect.company || !prospect.domain) throw new Error("Enter a company and a valid business website.");
  if (previous && previous.stage !== "research") throw new Error("Withdraw approval before editing.");
  const draft = { ...prospect, stage: "research" as const, verified: false };
  const table = db.from("sales_prospects");
  const write = previous
    ? table.update(draft).eq("id", previous.id).eq("updated_at", previous.updated_at)
    : table.insert(draft);
  const { data, error } = await write.select().single();
  check(error);
  return data!;
}

export async function moveProspect(row: SalesRow, stage: Exclude<Stage, "exported">, verified = false) {
  if (stage === "approved" && assess({ ...row, verified }).blockers.length) {
    throw new Error("Review all findings, exclusions and the report before approval.");
  }
  const changes = stage === "approved" ? { stage, verified } : { stage };
  const { data, error } = await db.from("sales_prospects").update(changes)
    .eq("id", row.id).eq("updated_at", row.updated_at).select().single();
  check(error);
  return data!;
}

export async function claimCsv(rows: SalesRow[]) {
  const csv = instantlyCsv(rows);
  const batch = rows.map(({ id, updated_at }) => ({ id, updated_at }));
  const { data, error } = await db.rpc("claim_sales_export", { batch });
  check(error);
  if (data !== batch.length) throw new Error("Reload to review the current queue.");
  return csv;
}

// A failed download must not require re-queuing a prospect. Recheck the
// exact exported version, RLS and the client exclusion trigger before recovery.
export async function recoverCsv(row: SalesRow) {
  if (row.stage !== "exported") throw new Error("Only exported records can be recovered.");
  const { data, error } = await db.from("sales_prospects").update({ stage: "exported" })
    .eq("stage", "exported").eq("id", row.id).eq("updated_at", row.updated_at).select().single();
  check(error);
  if (!data || data.stage !== "exported") throw new Error("Refresh before recovery.");
  return { csv: instantlyCsv([{ ...data, stage: "approved" }]), saved: data };
}

export function download(content: string, filename: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
