import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCustomerFitMap, useSaveFitScenario } from "@/hooks/useCustomerFitMap";
import type { BuyerQuestionMapModel } from "@/lib/fulfillment/buyerQuestionMap";
import {
  fitDraft, fitFields, groupFitRows, missingFitFields, type CustomerFitScenario,
} from "@/lib/fulfillment/customerFitMap";
import { useEditScope } from "../shared/edit/scope";
import { CustomerFitGraph } from "./CustomerFitGraph";

type Props = { clientId: string | undefined; businessName?: string; model?: BuyerQuestionMapModel | null };
type EditorProps = Props & { clientId: string; row?: CustomerFitScenario; close: () => void };
const selectStyle = "w-full rounded-md border bg-background p-2 text-sm font-normal";

function FitEditor({ clientId, model, row, close }: EditorProps) {
  const [draft, setDraft] = useState(() => fitDraft(row));
  const [confirm, setConfirm] = useState(false);
  const save = useSaveFitScenario(clientId);
  const missing = missingFitFields(draft, confirm);
  return (
    <Dialog open onOpenChange={open => { if (!open && !save.isPending) close(); }}>
      <DialogContent className="max-h-[90dvh] w-[95vw] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{row ? "Edit customer situation" : "Add customer situation"}</DialogTitle>
          <DialogDescription>
            Save a service and a situation to start. Leave unknown details blank until the business can confirm them.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={event => {
          event.preventDefault();
          if (!missing.length && !save.isPending) save.mutate({ row, draft, confirm }, { onSuccess: close });
        }}>
          <fieldset disabled={save.isPending} className="grid min-w-0 gap-4 sm:grid-cols-2">
            <label className="min-w-0 space-y-1 text-sm font-medium sm:col-span-2">
              <span>Related buyer question (optional)</span>
              <select className={selectStyle} value={draft.question_id ?? ""}
                onChange={event => {
                  setDraft({ ...draft, question_id: event.target.value || null });
                  setConfirm(false);
                }}>
                <option value="">No linked question</option>
                {draft.question_id && !model?.questionById.has(draft.question_id) &&
                  <option value={draft.question_id}>Keep existing link</option>}
                {model?.questions.map(q => <option key={q.id} value={q.id}>{q.text}</option>)}
              </select>
            </label>
            {fitFields.map(([name, label, hint]) => {
              const input = {
                className: "font-normal", placeholder: hint, value: draft[name],
                onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                  const shared = name === "segment" || name === "service" || name === "situation";
                  setDraft({
                    ...draft, [name]: event.target.value,
                    pulse_visible: shared ? false : draft.pulse_visible,
                    track_prompt: name === "test_prompt" ? false : draft.track_prompt,
                  });
                  setConfirm(false);
                },
              };
              return (
                <label key={name} className={"space-y-1 text-sm font-medium" + (name === "situation" || name === "alternatives" || name === "test_prompt" ? " sm:col-span-2" : "")}>
                  <span>{label}</span>
                  {name === "segment" || name === "service" ? <Input {...input} /> : <Textarea rows={3} {...input} />}
                </label>
              );
            })}
            <div className="space-y-3 rounded-lg border p-3 text-sm sm:col-span-2">
              <div>
                <label className="flex items-center gap-2 font-medium">
                  <input type="checkbox" checked={draft.pulse_visible}
                    onChange={event => setDraft({ ...draft, pulse_visible: event.target.checked })} />
                  Show audience, service and situation in signed-in Pulse
                </label>
                <p className="mt-1 pl-5 text-xs text-muted-foreground">
                  Review these three fields for private details. If you change any of them, check this box again to share the update.
                </p>
              </div>
              <label className="block max-w-xs space-y-1 font-medium">
                <span>Prompt language and country</span>
                <select className={selectStyle} value={draft.test_locale}
                  onChange={event => setDraft({ ...draft, test_locale: event.target.value, track_prompt: false })}>
                  <option value="en-US">English (United States)</option>
                  <option value="en-CA">English (Canada)</option>
                  <option value="en-AU">English (Australia)</option>
                </select>
              </label>
              <div>
                <label className="flex items-center gap-2 font-medium">
                  <input type="checkbox" disabled={!draft.test_prompt.trim()} checked={draft.track_prompt}
                    onChange={event => setDraft({ ...draft, track_prompt: event.target.checked })} />
                  Use in AI visibility tracking
                </label>
                <p className="mt-1 pl-5 text-xs text-muted-foreground">
                  Only use public prompts. Leave out personal information and internal notes. Tracking uses the existing schedule and budget.
                  Check this box again after changing the prompt or country.
                </p>
              </div>
            </div>
            <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm sm:col-span-2">
              {row?.verified_at && <p>Saving a draft removes the previous owner confirmation.</p>}
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={confirm} onChange={event => setConfirm(event.target.checked)} />
                The owner confirmed these details and I recorded the source above.
              </label>
              {confirm && (
                <label className="block space-y-1">
                  <span>Owner name</span>
                  <Input value={draft.confirmed_by} onChange={event => setDraft({ ...draft, confirmed_by: event.target.value })} />
                </label>
              )}
              {!!missing.length && <p className="text-muted-foreground" role="status">Complete {missing.join(", ")} to save.</p>}
              {save.isError && <p className="text-destructive" role="alert">{save.error.message}</p>}
            </div>
            <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="outline" onClick={close}>Cancel</Button>
              <Button type="submit" disabled={!!missing.length || save.isPending}>
                {save.isPending ? "Saving…" : confirm ? "Save owner confirmation" : "Save draft"}
              </Button>
            </div>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}


function FitSummary({ row }: { row: CustomerFitScenario }) {
  return (
    <span className="mt-1 block break-words text-xs font-normal text-muted-foreground">
      {row.segment || "Audience unspecified"} · {row.service} ·{" "}
      {row.verified_at
        ? "Owner confirmed · " + row.confirmed_by + " · " + new Date(row.verified_at).toLocaleDateString()
        : "Draft · Needs owner review"}
    </span>
  );
}

function FitDetails({ row, model, edit }: {
  row: CustomerFitScenario; model: Props["model"]; edit?: () => void;
}) {
  const tracking = row.tracking_status ?? (row.track_prompt ? "Requested · no linked prompt yet" : "No linked prompt");
  return (
    <div className="break-words text-sm">
      <dl className="mt-4 grid gap-4 border-t pt-4 sm:grid-cols-2">
        {fitFields.slice(3).map(([field, title]) => (
          <div key={field} className="min-w-0">
            <dt className="font-medium">{title}</dt>
            <dd className="whitespace-pre-wrap text-muted-foreground">{row[field] || "Not recorded"}</dd>
          </div>
        ))}
        {row.question_id && (
          <div className="min-w-0">
            <dt className="font-medium">Related buyer question</dt>
            <dd>{model?.questionById.get(row.question_id)?.text ?? "Linked question unavailable"}</dd>
          </div>
        )}
        <div>
          <dt className="font-medium">Signed-in Pulse</dt>
          <dd>{row.pulse_visible ? "Audience, service and situation shared" : "Hidden"}</dd>
        </div>
        <div>
          <dt className="font-medium">AI visibility tracking</dt>
          <dd><span>{tracking}</span>{row.test_prompt && " · " + row.test_locale}</dd>
          <dd className="text-muted-foreground">
            {row.tests == null ? "Tests unavailable" : row.tests.toLocaleString() + (row.tests === 1 ? " test" : " tests")} ·{" "}
            {row.mentions == null ? "Mentions unavailable" : row.mentions.toLocaleString() + (row.mentions === 1 ? " mention" : " mentions")}
          </dd>
        </div>
      </dl>
      {edit && <Button size="sm" variant="outline" className="mt-4" onClick={edit}>Edit situation</Button>}
    </div>
  );
}

// Reset the selection, filters and unsaved editor when switching clients.
export function CustomerFitMap(props: Props) {
  return props.clientId ? <ClientFitMap key={props.clientId} {...props} clientId={props.clientId} /> : null;
}

function ClientFitMap({ clientId, businessName, model }: Props & { clientId: string }) {
  const query = useCustomerFitMap(clientId);
  const { canEdit, clientId: scopeId } = useEditScope();
  const [editing, setEditing] = useState<CustomerFitScenario | "new" | null>(null);
  const [view, setView] = useState<"map" | "list">("map");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [by, setBy] = useState<"segment" | "service">("service");
  const [search, setSearch] = useState("");
  if (query.isError) return (
    <div className="flex items-center gap-3" role="alert">
      Could not load the Customer Fit Map.
      <Button size="sm" variant="outline" disabled={query.isFetching} onClick={() => query.refetch()}>Try again</Button>
    </div>
  );
  if (!query.data) return <p role="status">Loading customer situations…</p>;
  const rows = query.data.filter(row => row.client_id === clientId);
  const groups = groupFitRows(rows, by, search);
  const visible = groups.flatMap(([, items]) => items);
  const selected = visible.find(row => row.id === selectedId);
  const editable = canEdit && scopeId === clientId;
  const details = (row: CustomerFitScenario) => (
    <FitDetails row={row} model={model} edit={editable ? () => {
      setSelectedId(null);
      setEditing(row);
    } : undefined} />
  );
  return (
    <section aria-label="Customer Fit Map" className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Customer Fit Map</h2>
          <p className="text-sm text-muted-foreground">Compare who benefits, when to pass and what to suggest instead.</p>
        </div>
        {editable && <Button size="sm" onClick={() => setEditing("new")}>Add situation</Button>}
      </div>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-sm">
          No situations recorded yet. Start with a recent inquiry. What did the customer need and who could help?
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Customer fit view" className="inline-flex gap-1 rounded-lg bg-muted p-1">
            {(["map", "list"] as const).map(mode => (
              <Button key={mode} type="button" size="sm" variant={view === mode ? "secondary" : "ghost"}
                className="aria-pressed:bg-card aria-pressed:shadow-sm" aria-pressed={view === mode}
                onClick={() => { setSelectedId(null); setView(mode); }}>
                {mode === "map" ? "Map" : "List"}
              </Button>
            ))}
          </div>
          <Input aria-label="Filter situations" placeholder="Search situations or services" className="max-w-xs"
            value={search} onChange={event => { setSearch(event.target.value); setSelectedId(null); }} />
          {view === "list" && <>
            <select aria-label="Group by" className={selectStyle + " max-w-48"} value={by}
              onChange={event => setBy(event.target.value === "service" ? "service" : "segment")}>
              <option value="service">Group by service</option>
              <option value="segment">Group by audience</option>
            </select>
            <span className="text-sm text-muted-foreground">
              {visible.filter(row => row.verified_at).length} of {visible.length} confirmed by the owner
            </span>
          </>}
        </div>
      )}
      {!!rows.length && !groups.length && <p role="status">No matching situations. Try another search.</p>}
      {view === "map" && !!visible.length && (
        <CustomerFitGraph businessName={businessName?.trim() || "Your business"}
          rows={visible.map(({ id, service, segment, situation, verified_at }) =>
            ({ id, service, segment, situation, confirmed: !!verified_at }))}
          selectedId={selectedId} onSelect={setSelectedId} />
      )}
      {view === "map" && selected && (
        <Dialog open onOpenChange={open => { if (!open) setSelectedId(null); }}>
          <DialogContent className="max-h-[90dvh] w-[95vw] max-w-3xl overflow-y-auto">
            <DialogHeader className="min-w-0">
              <DialogTitle className="break-words">{selected.situation}</DialogTitle>
              <DialogDescription><FitSummary row={selected} /></DialogDescription>
            </DialogHeader>
            {details(selected)}
          </DialogContent>
        </Dialog>
      )}
      {view === "list" && groups.map(([label, items]) => (
        <div key={label} className="space-y-2">
          <h3 className="break-words text-sm font-semibold">{label} ({items.length})</h3>
          <div className="space-y-2 border-l-2 pl-3">
            {items.map(row => (
              <details key={row.id} className="break-words rounded-lg border bg-card p-3 text-sm">
                <summary className="cursor-pointer font-medium">
                  {row.situation}
                  <FitSummary row={row} />
                </summary>
                {details(row)}
              </details>
            ))}
          </div>
        </div>
      ))}
      {editable && editing &&
        <FitEditor clientId={clientId} model={model} row={editing === "new" ? undefined : editing} close={() => setEditing(null)} />}
    </section>
  );
}
