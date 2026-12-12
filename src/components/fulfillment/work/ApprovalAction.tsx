import type { Json } from "@/integrations/supabase/types";

/** The stored change behind an approval request for an app action, in the shape the database writes it. */
export interface AppAction {
  areaLabel: string;
  does: string;
  about: [string, string][];
  values: [string, string][];
}

const LABELS: Record<string, string> = {
  status: "Status",
  scheduled_for: "Publish time",
  scheduled_date: "Post time",
  body_richtext: "Reply to the client",
  title: "Title",
  name: "Name",
  page_name: "Page",
  caption_text: "Caption",
  topic_category: "Topic",
  slug: "Slug",
};

const label = (key: string) => LABELS[key] ?? key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

function text(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") {
    // A timestamp reads better in the viewer's own time zone.
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) && !Number.isNaN(Date.parse(value))) return new Date(value).toLocaleString();
    return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

const pairs = (value: unknown): [string, string][] =>
  value && typeof value === "object" && !Array.isArray(value)
    ? Object.entries(value as Record<string, unknown>).map(([k, v]) => [label(k), text(v)] as [string, string]).filter(([, v]) => v !== "")
    : [];

/** Reads an approval's payload. Returns null when it is not an app action (an older or external approval). */
export function readAppAction(payload: Json | null | undefined): AppAction | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const p = payload as Record<string, unknown>;
  if (p.app_action !== true) return null;
  return {
    areaLabel: typeof p.area_label === "string" ? p.area_label : typeof p.area === "string" ? label(p.area) : "Record",
    does: typeof p.does === "string" ? p.does : "",
    about: pairs(p.about),
    values: pairs(p.values),
  };
}

/** What approving will do, shown to the person before they decide. */
export function ApprovalAction({ payload, executedAt }: { payload: Json | null | undefined; executedAt?: string | null }) {
  const action = readAppAction(payload);
  if (!action) return null;
  return (
    <div className="space-y-2 rounded-md bg-muted/50 p-2" data-testid="approval-action">
      <p className="font-medium">
        {executedAt ? "Carried out on approval" : "Approving does this, straight away"}
        <span className="font-normal text-muted-foreground"> · {action.areaLabel}</span>
      </p>
      {action.does && <p>{action.does}</p>}
      {action.about.length > 0 && (
        <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {action.about.map(([k, v]) => (
            <div key={`about-${k}`} className="contents">
              <dt>{k}</dt>
              <dd className="break-words">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <dl className="space-y-1">
        {action.values.map(([k, v]) => (
          <div key={`value-${k}`}>
            <dt className="text-xs text-muted-foreground">{k} becomes</dt>
            <dd className="whitespace-pre-wrap break-words">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
