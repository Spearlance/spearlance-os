import { supabase } from "@/integrations/supabase/client";
import type { AgentScope } from "./store";

export const capabilities = {
  research: ["Web research", "Search public sources and open pages. Each search uses a separate model request."],
  reporting: ["Internal reporting", "Read performance reports and Duda statistics."],
  opportunities: ["Opportunity discovery", "Review SEO, buyer questions, authority, local search and ads data."],
  content: ["Content drafting", "Delegate work to the Content specialist."],
  monitoring: ["Website monitoring", "Read existing site health checks and monitoring results."],
  duda_draft: ["Duda draft edits", "Change the text of one paragraph or heading in a draft."],
  clickup: ["ClickUp task creation", "Queue one task for the client’s linked list. Assignment and execution stay off."],
} as const;

export const modeNames = { automatic: "Automatic", ask: "Ask first", blocked: "Blocked" } as const;
export type Mode = keyof typeof modeNames;
export type Capability = keyof typeof capabilities;
export type Changes = Partial<Record<Capability, Mode | null>>;
export const keys = Object.keys(capabilities) as Capability[];
export const restricted = (key: Capability) => key === "duda_draft" || key === "clickup";
export const initialMode = (key: Capability): Mode => restricted(key) ? "ask" : "automatic";

export interface Permissions {
  scope: string;
  revision: string;
  defaults: Record<Capability, Mode>;
  overrides: Partial<Record<Capability, Mode>>;
  effective: Record<Capability, Mode>;
}

// Unknown deployments can never present a write tool as available.
export function isDevelopmentProject() {
  try {
    return new URL(import.meta.env.VITE_SUPABASE_URL).origin === "https://zlljsdaxsggkasvympku.supabase.co";
  } catch { return false; }
}

function validMap(map: unknown, sparse = false) {
  if (!map || typeof map !== "object" || Array.isArray(map)) return false;
  const entries = Object.entries(map);
  return (sparse || entries.length === keys.length) && entries.every(([key, value]) =>
    keys.includes(key as Capability) && (value === "blocked" || value === "ask" ||
      (value === "automatic" && !restricted(key as Capability))));
}

function validate(value: unknown, scope: string): value is Permissions {
  const p = value as Permissions;
  return p?.scope === scope && typeof p.revision === "string" && !!p.revision &&
    validMap(p.defaults) && validMap(p.overrides, true) && validMap(p.effective) &&
    (scope !== "agency" || Object.keys(p.overrides).length === 0) &&
    keys.every(key => p.effective[key] === (p.defaults[key] === "blocked" ? "blocked" : p.overrides[key] ?? p.defaults[key]));
}

// These RPCs ship in the permissions migration. Until then, leave the controls unavailable.
type Rpc = (name: string, args: Record<string, unknown>) => {
  abortSignal(signal: AbortSignal): PromiseLike<{ data: unknown; error: { message: string } | null }>;
};
export async function permissions(view: AgentScope, signal: AbortSignal, save?: { revision: string; changes: Changes }) {
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (signal.aborted || authError || user?.id !== view.userId) throw new Error("Account changed");
  const rpc = supabase.rpc.bind(supabase) as unknown as Rpc;
  const result = await (save
    ? rpc("eve_save_permissions", { _scope: view.scope, _revision: save.revision, _changes: save.changes })
    : rpc("eve_permission_settings", { _scope: view.scope })).abortSignal(signal);
  if (result.error?.message.includes("FF|CONFLICT|")) throw new Error("Conflict");
  if (result.error || signal.aborted || !validate(result.data, view.scope)) throw new Error("Unavailable");
  const snapshot = result.data;
  if (save) {
    const matches = keys.every(key => {
      if (!(key in save.changes)) return true;
      const requested = save.changes[key];
      return view.scope === "agency"
        ? snapshot.defaults[key] === (requested ?? initialMode(key))
        : (snapshot.overrides[key] ?? null) === requested;
    });
    if (!matches || snapshot.revision === save.revision) throw new Error("Unverified save");
  }
  return snapshot;
}
