export const fitFields = [
  ["segment", "Audience", "Who is making the decision?"],
  ["service", "Service", "Which service is the customer considering?"],
  ["situation", "Customer situation", "Write the search in the customer's words, including place and timing."],
  ["ideal_fit", "Good fit", "What makes the team a good choice here?"],
  ["exclusions", "When to pass", "Who should decline this service, and why?"],
  ["limits", "Service limits", "Minimum job size, geography, capacity or scheduling constraints."],
  ["budget", "Budget and pricing", "Currency, minimum or typical range, what's included and what changes the price."],
  ["alternatives", "Better alternatives", "When would a specialist, a competitor, DIY or waiting work better?"],
  ["evidence", "Evidence", "Cite a source, an example or dated notes from the owner's review."],
  ["owner_question", "Ask the owner", "Which fact or trade-off still needs to be checked?"],
  ["test_prompt", "AI test prompt", "Write a public, unbranded question. Include the market and omit names, contact details and private notes."],
] as const;

export type FitField = (typeof fitFields)[number][0];
export type FitDraft = Record<FitField, string> & { question_id: string | null; confirmed_by: string; pulse_visible: boolean; track_prompt: boolean; test_locale: string };
export type CustomerFitScenario = FitDraft & {
  id: string;
  client_id: string;
  updated_at: string;
  tracking_status?: "active" | "paused" | "retired" | null;
  tests?: number | null;
  mentions?: number | null;
  verified_at: string | null;
};

export function fitDraft(row?: CustomerFitScenario): FitDraft {
  const fields = Object.fromEntries(fitFields.map(([key]) => [key, row?.[key] ?? ""])) as Record<FitField, string>;
  // Editing must never carry the previous owner's sign-off forward.
  return { ...fields, question_id: row?.question_id ?? null, confirmed_by: "",
    pulse_visible: row?.pulse_visible ?? false, track_prompt: row?.track_prompt ?? false,
    test_locale: row?.test_locale ?? "en-US" };
}

export function missingFitFields(draft: FitDraft, confirm: boolean): string[] {
  const labels: string[] = [];
  for (const [key, label] of fitFields) {
    const required = key === "service" || key === "situation" || (confirm && key !== "segment" && key !== "owner_question" && key !== "test_prompt");
    if (required && !draft[key].trim()) labels.push(label);
  }
  if ((draft.track_prompt && draft.test_prompt.trim().length < 3) || draft.test_prompt.trim().length > 1000) labels.push("AI test prompt (3 to 1,000 characters)");
  if (confirm && !draft.confirmed_by.trim()) labels.push("Owner name");
  return labels;
}

export function fitValues(draft: FitDraft, confirm: boolean) {
  const missing = missingFitFields(draft, confirm);
  if (missing.length) throw new Error("Complete these fields first. " + missing.join(", "));
  const result = fitDraft();
  for (const [key] of fitFields) result[key] = draft[key].trim();
  result.pulse_visible = draft.pulse_visible;
  result.track_prompt = draft.track_prompt;
  result.test_locale = draft.test_locale;
  result.question_id = draft.question_id || null;
  result.confirmed_by = confirm ? draft.confirmed_by.trim() : "";
  // A non-null timestamp requests confirmation. The database uses server time.
  return { ...result, verified_at: confirm ? new Date().toISOString() : null };
}

export function groupFitRows(rows: CustomerFitScenario[], by: "segment" | "service", search: string) {
  const needle = search.trim().toLowerCase();
  const groups = new Map<string, CustomerFitScenario[]>();
  for (const row of rows) {
    if (needle && !fitFields.some(([key]) => row[key].toLowerCase().includes(needle))) continue;
    const label = row[by] || "Audience unspecified";
    const group = groups.get(label) ?? [];
    group.push(row);
    groups.set(label, group);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b));
}
