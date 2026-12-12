import { useState } from "react";
import { AlertTriangle, CalendarClock, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useFulfillmentMutation } from "@/hooks/useFulfillmentEdits";
import { usePitchPipeline, usePitchSummary } from "@/hooks/usePitches";
import { editError } from "@/lib/fulfillment/edits";
import {
  KIND_LABELS, PITCH_STAGES, PITCH_STAGE_LABELS, PROVIDERS, PROVIDER_LABELS, SUBMISSION_CHANNELS,
  actionsFor, approvalEvidence, dueLabel, flattenPitches, outcomesFor, type BuildingSummary, type PitchRow,
} from "@/lib/fulfillment/pitches";
import { formatDate, safeHttpUrl } from "@/lib/fulfillment/records";
import { formatDateTime } from "@/lib/fulfillment/work";
import { TonePill, VerificationBadge, type Tone } from "../../shared/badges";
import { DetailPanel, ExternalAddress, Field, Fields, None, Section } from "../../shared/DetailPanel";
import { RecordTools } from "../../shared/edit/RecordTools";
import { useEditScope } from "../../shared/edit/scope";
import { RecordTable, type Column } from "../../shared/RecordTable";
import { EmptyCard, ErrorCard, LoadingCard } from "../../shared/states";

const STAGE_TONE: Record<string, Tone> = {
  matched: "neutral", drafting: "neutral", awaiting_approval: "amber", approved: "sky", submitted: "sky", selected: "green",
  published: "green", declined: "red", expired: "dashed", withdrawn: "dashed",
};

export const PitchStageBadge = ({ stage }: { stage: string }) => (
  <TonePill tone={STAGE_TONE[stage] ?? "neutral"}>{PITCH_STAGE_LABELS[stage as keyof typeof PITCH_STAGE_LABELS] ?? stage}</TonePill>
);

function DueText({ p }: { p: PitchRow }) {
  const t = dueLabel(p);
  if (!t) return <span className="text-muted-foreground">No deadline</span>;
  return (
    <span className={p.is_overdue ? "inline-flex items-center gap-1 font-medium text-red-700 dark:text-red-300" : ""}>
      {p.is_overdue ? <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> : <CalendarClock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />}
      {formatDate(p.deadline as string)}: {t}
    </span>
  );
}

const pct = (r: number | null) => (r === null ? "No outcomes yet" : `${Math.round(r * 100)}%`);

/** Simple counts worked out from the records when the screen opens. Nothing here is stored. */
export function SummaryStrip({ s }: { s: BuildingSummary }) {
  const items: [string, string, string?][] = [
    ["Opportunities recorded", String(s.opportunitiesRecorded)],
    ["Waiting for an expert", String(s.waitingForExpertNow), s.overdueNow > 0 ? `${s.overdueNow} overdue` : undefined],
    ["Approvals", String(s.approvalsTotal), `${s.approvalsByExpert} by the expert, ${s.approvalsUnderPermission} under a standing permission`],
    ["Submitted", String(s.submissions)],
    ["Selection rate", pct(s.selectionRate)],
    ["Placements", String(s.placements), `${s.placementsVerified} verified by a person`],
  ];
  return (
    <section aria-label="Authority building summary" className="space-y-1">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-lg border bg-card p-4 md:grid-cols-3 lg:grid-cols-6">
        {items.map(([label, value, note]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-xl font-semibold tabular-nums">{value}</dd>
            {note && <p className="text-xs text-muted-foreground">{note}</p>}
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">Last 90 days (counted from the records when you open this screen).</p>
    </section>
  );
}

/* ---------------------------------------------------------------------------------------------- */

type Mode = "none" | "submit" | "outcome" | "withdraw" | "permission";

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <p role="note" className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

export function PitchPanel({ pitch, onClose, opportunityDetail }: {
  pitch: PitchRow; onClose: () => void;
  opportunityDetail?: { summary: string | null; detail: string | null; internalNotes: string | null; sourceLink: string | null; providerResultId: string | null };
}) {
  const { clientId, canEdit } = useEditScope();
  const [text, setText] = useState(pitch.draft_text ?? "");
  const [mode, setMode] = useState<Mode>("none");
  const [channel, setChannel] = useState("email");
  const [providerId, setProviderId] = useState("");
  const [outcome, setOutcome] = useState("");
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const input = { pitch_id: pitch.id };
  const done = (msg: string) => ({ onSuccess: () => { toast.success(msg); setMode("none"); }, onError: (e: unknown) => toast.error(editError(e).message) });
  const saveDraft = useFulfillmentMutation<{ approval_voided?: boolean }>(clientId, "save_pitch_draft");
  const request = useFulfillmentMutation(clientId, "request_pitch_approval");
  const approve = useFulfillmentMutation(clientId, "approve_pitch_under_permission");
  const submit = useFulfillmentMutation(clientId, "record_pitch_submission");
  const record = useFulfillmentMutation(clientId, "record_pitch_outcome");
  const withdraw = useFulfillmentMutation(clientId, "withdraw_pitch");
  const busy = [saveDraft, request, approve, submit, record, withdraw].some((m) => m.isPending);
  const actions = canEdit ? actionsFor(pitch) : [];
  const can = (a: (typeof actions)[number]) => actions.includes(a);
  const dirty = text.trim() !== (pitch.draft_text ?? "").trim();
  const outcomes = outcomesFor(pitch.stage);
  const evidence = approvalEvidence(pitch, formatDateTime);
  const detail = opportunityDetail;

  return (
    <DetailPanel
      eyebrow="Pitch"
      title={`${pitch.expert_name} for ${pitch.outlet ?? pitch.opportunity_title}`}
      badges={<><PitchStageBadge stage={pitch.stage} />{pitch.is_overdue && <TonePill tone="red" icon={AlertTriangle}>Overdue</TonePill>}</>}
      closeLabel="Close pitch details"
      onClose={onClose}
    >
      <Section title="The opportunity">
        <Fields>
          <Field label="Outlet">{pitch.outlet ?? <None>Not recorded</None>}</Field>
          <Field label="Kind">{pitch.opportunity_kind ? KIND_LABELS[pitch.opportunity_kind] ?? pitch.opportunity_kind : <None>Not recorded</None>}</Field>
          <Field label="Provider">{PROVIDER_LABELS[pitch.provider] ?? pitch.provider}{detail?.providerResultId ? `, ${detail.providerResultId}` : ""}</Field>
          <Field label="Deadline"><DueText p={pitch} /></Field>
          <Field label="What is being asked" wide>{detail?.summary ?? <None>Not recorded</None>}</Field>
          {detail?.detail && <Field label="Full request" wide><span className="whitespace-pre-line">{detail.detail}</span></Field>}
          {detail?.sourceLink && <Field label="Learn more" wide><ExternalAddress url={detail.sourceLink} /></Field>}
          {detail?.internalNotes && <Field label="Internal notes (staff and agents only; the expert never sees these)" wide><span className="whitespace-pre-line">{detail.internalNotes}</span></Field>}
        </Fields>
      </Section>

      <Section title="The match">
        <Fields>
          <Field label="Expert">{pitch.expert_name}</Field>
          <Field label="Match score (staff only)">{pitch.match_score === null ? <None>Not scored</None> : `${pitch.match_score} of 100`}</Field>
          <Field label="Why we thought of them (shown to the expert)" wide>{pitch.match_rationale ?? <None>No reason recorded</None>}</Field>
        </Fields>
      </Section>

      <Section title="The wording">
        {pitch.stage === "approved" && <Warning>Editing an approved pitch voids the approval. The expert must approve the new wording before it can be submitted.</Warning>}
        {pitch.stage === "awaiting_approval" && <Warning>The expert is looking at this wording. If you change it, they will see the new version when they open it.</Warning>}
        {pitch.draft_last_edited_by === "expert" && <p className="text-sm text-muted-foreground">The expert edited this wording themselves.</p>}
        {can("save_draft") ? (
          <div className="space-y-2">
            <Label htmlFor={`draft-${pitch.id}`}>Pitch or quote prepared for the expert</Label>
            <Textarea id={`draft-${pitch.id}`} value={text} onChange={(e) => setText(e.target.value)} rows={7} maxLength={10000} />
            <Button type="button" size="sm" disabled={!dirty || text.trim() === "" || busy}
              onClick={() => saveDraft.mutate({ ...input, draft_text: text.trim(), expected_updated_at: pitch.updated_at }, done(pitch.stage === "approved" ? "Saved. The approval was voided." : "Wording saved."))}>
              Save wording
            </Button>
          </div>
        ) : (
          <p className="whitespace-pre-line text-sm">{pitch.draft_text ?? <None>No wording yet</None>}</p>
        )}
        {(pitch.knowledge_items?.length ?? 0) > 0 && (
          <div className="space-y-2" role="group" aria-label="Statements this wording relies on">
            <p className="text-sm font-medium">Statements this wording relies on</p>
            {(pitch.unverified_knowledge_count ?? 0) > 0 && (
              <Warning>
                {pitch.unverified_knowledge_count === 1 ? "1 statement is" : `${pitch.unverified_knowledge_count} statements are`} not confirmed by both the team and the expert.
                Check the Knowledge tab on the expert before this goes out.
              </Warning>
            )}
            <ul className="space-y-1.5">
              {pitch.knowledge_items?.map((k) => (
                <li key={k.id} className="flex flex-wrap items-start gap-2 text-sm">
                  <TonePill tone={k.is_usable ? "green" : "amber"}>{k.is_usable ? "Confirmed by both" : "Not confirmed by both"}</TonePill>
                  <span className="min-w-0 break-words">{k.statement}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <Field label="The expert's own notes (read only)" wide>{pitch.expert_input ? <span className="whitespace-pre-line">{pitch.expert_input}</span> : <None>None</None>}</Field>
      </Section>

      <Section title="Approval">
        {evidence ? (
          <p className="flex gap-2 text-sm"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />{evidence}</p>
        ) : pitch.stage === "declined" && pitch.declined_by === "expert" ? (
          <p className="text-sm">The expert declined this on {pitch.declined_at ? formatDateTime(pitch.declined_at) : "an earlier date"}.{pitch.decline_reason ? ` Reason: ${pitch.decline_reason}` : ""}</p>
        ) : (
          <p className="text-sm text-muted-foreground">Not approved. Nothing is submitted until the expert approves the exact wording.</p>
        )}
        {pitch.standing_permission_active && <p className="text-sm text-muted-foreground">This expert has an active standing permission to be quoted without approving each pitch.</p>}
      </Section>

      {(pitch.submitted_at || pitch.outcome_recorded_at || pitch.placement_url) && (
        <Section title="After approval">
          <Fields>
            {pitch.submitted_at && <Field label="Submitted">{formatDateTime(pitch.submitted_at)} by {pitch.submitted_by_kind}, via {pitch.submission_channel}{pitch.provider_submission_id ? ` (${pitch.provider_submission_id})` : ""}</Field>}
            {pitch.declined_by === "outlet" && <Field label="Declined by the outlet">{pitch.decline_reason ?? "No reason given"}</Field>}
            {pitch.placement_url && <Field label="Placement" wide><ExternalAddress url={pitch.placement_url} /></Field>}
            {pitch.media_feature_id && <Field label="Media feature">Recorded <VerificationBadge status={pitch.media_feature_verification} /> (a person verifies it in the Media features record)</Field>}
          </Fields>
        </Section>
      )}

      {actions.length > 0 && (
        <Section title="Actions">
          <div className="flex flex-wrap gap-2">
            {can("request_approval") && (
              <Button type="button" size="sm" disabled={busy || dirty} onClick={() => request.mutate({ ...input, expected_updated_at: pitch.updated_at }, done("Approval requested. It now shows on the expert's page."))}>
                Request approval
              </Button>
            )}
            {can("approve_under_permission") && <Button type="button" size="sm" variant="secondary" disabled={busy || dirty} onClick={() => setMode("permission")}>Approve under standing permission</Button>}
            {can("record_submission") && <Button type="button" size="sm" disabled={busy || dirty} onClick={() => setMode("submit")}>Record submission</Button>}
            {can("record_outcome") && <Button type="button" size="sm" disabled={busy} onClick={() => { setMode("outcome"); setOutcome(outcomes[0]?.value ?? ""); }}>Record outcome</Button>}
            {can("withdraw") && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setMode("withdraw")}>Withdraw</Button>}
          </div>
          {dirty && <p className="text-xs text-muted-foreground">Save the wording first.</p>}

          {mode === "permission" && (
            <div className="space-y-2 rounded-md border p-3" role="group" aria-label="Approve under standing permission">
              <p className="text-sm">
                You are approving this for {pitch.expert_name} under their recorded standing permission to be quoted without approving each pitch. The approval is for exactly this wording and is recorded in your name.
              </p>
              <div className="flex gap-2">
                <Button type="button" size="sm" disabled={busy} onClick={() => approve.mutate({ ...input, expected_updated_at: pitch.updated_at }, done("Approved under the standing permission."))}>Confirm approval</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setMode("none")}>Cancel</Button>
              </div>
            </div>
          )}
          {mode === "submit" && (
            <div className="space-y-3 rounded-md border p-3" role="group" aria-label="Record submission">
              <p className="text-sm text-muted-foreground">This records that the pitch was sent. It does not send anything.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Channel</Label>
                  <Select value={channel} onValueChange={setChannel}>
                    <SelectTrigger aria-label="Channel"><SelectValue /></SelectTrigger>
                    <SelectContent>{SUBMISSION_CHANNELS.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`sid-${pitch.id}`}>Provider submission id (optional)</Label>
                  <Input id={`sid-${pitch.id}`} value={providerId} onChange={(e) => setProviderId(e.target.value)} maxLength={200} />
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="button" size="sm" disabled={busy} onClick={() => submit.mutate({ ...input, submission_channel: channel, ...(providerId.trim() ? { provider_submission_id: providerId.trim() } : {}) }, done("Submission recorded."))}>Record submission</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setMode("none")}>Cancel</Button>
              </div>
            </div>
          )}
          {mode === "outcome" && (
            <div className="space-y-3 rounded-md border p-3" role="group" aria-label="Record outcome">
              <div className="space-y-1.5">
                <Label>What happened</Label>
                <Select value={outcome} onValueChange={setOutcome}>
                  <SelectTrigger aria-label="Outcome"><SelectValue placeholder="Choose one" /></SelectTrigger>
                  <SelectContent>{outcomes.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              {outcome === "published" && (
                <div className="space-y-1.5">
                  <Label htmlFor={`url-${pitch.id}`}>Address of the placement</Label>
                  <Input id={`url-${pitch.id}`} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
                  <p className="text-xs text-muted-foreground">This creates a media feature for the expert, marked "Needs review". A person verifies it afterwards.</p>
                </div>
              )}
              {outcome === "declined" && (
                <div className="space-y-1.5">
                  <Label htmlFor={`note-${pitch.id}`}>The outlet's reason (optional)</Label>
                  <Input id={`note-${pitch.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
                </div>
              )}
              <div className="flex gap-2">
                <Button type="button" size="sm" disabled={busy || !outcome || (outcome === "published" && !safeHttpUrl(url.trim()))}
                  onClick={() => record.mutate({ ...input, outcome, ...(outcome === "published" ? { placement_url: url.trim() } : {}), ...(outcome === "declined" && note.trim() ? { note: note.trim() } : {}) }, done("Outcome recorded."))}>
                  Record outcome
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setMode("none")}>Cancel</Button>
              </div>
            </div>
          )}
          {mode === "withdraw" && (
            <div className="space-y-2 rounded-md border p-3" role="group" aria-label="Withdraw pitch">
              <p className="text-sm">Withdraw this pitch. The expert will no longer see it. It cannot be brought back; match the expert again if needed.</p>
              <Label htmlFor={`why-${pitch.id}`}>Reason (optional)</Label>
              <Input id={`why-${pitch.id}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} />
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => withdraw.mutate({ ...input, ...(reason.trim() ? { reason: reason.trim() } : {}) }, done("Pitch withdrawn."))}>Withdraw pitch</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setMode("none")}>Cancel</Button>
              </div>
            </div>
          )}
        </Section>
      )}

      <RecordTools recordType="expert_pitch" recordId={pitch.id} />
    </DetailPanel>
  );
}

/* ---------------------------------------------------------------------------------------------- */

const COLUMNS: Column<PitchRow>[] = [
  { key: "expert", label: "Expert", cell: (r) => r.expert_name, sort: (r) => r.expert_name },
  { key: "outlet", label: "Outlet", className: "min-w-[9rem]", cell: (r) => r.outlet ?? r.opportunity_title, sort: (r) => r.outlet ?? r.opportunity_title },
  { key: "stage", label: "Stage", cell: (r) => <PitchStageBadge stage={r.stage} />, sort: (r) => PITCH_STAGES.indexOf(r.stage), csv: (r) => PITCH_STAGE_LABELS[r.stage] },
  { key: "deadline", label: "Deadline", className: "whitespace-nowrap", cell: (r) => <DueText p={r} />, sort: (r) => r.deadline, csv: (r) => (r.deadline ? `${r.deadline}${r.is_overdue ? " (overdue)" : ""}` : "") },
  { key: "provider", label: "Provider", cell: (r) => PROVIDER_LABELS[r.provider] ?? r.provider, sort: (r) => r.provider },
  { key: "score", label: "Match", numeric: true, cell: (r) => r.match_score ?? "", sort: (r) => r.match_score },
];

/** Inside an expert's own panel the expert is known and the space is narrow. */
const EXPERT_COLUMNS = COLUMNS.filter((c) => c.key === "outlet" || c.key === "stage" || c.key === "deadline");

/** The pitch pipeline: every pitch with its stage, deadline and overdue flag, and a panel to work one. */
export function PitchesView({ clientId, entityId }: { clientId: string | undefined; entityId?: string }) {
  const pipeline = usePitchPipeline(clientId);
  const summary = usePitchSummary(clientId, !entityId);
  if (pipeline.isLoading) return <LoadingCard label="Loading the pitches" />;
  if (pipeline.isError || !pipeline.data) return <ErrorCard title="The pitches could not be loaded." onRetry={() => pipeline.refetch()} retrying={pipeline.isFetching} />;

  const byOpp = new Map(pipeline.data.opportunities.map((o) => [o.id, o]));
  const rows = flattenPitches(pipeline.data).filter((p) => !entityId || p.entity_id === entityId);
  const detailFor = (p: PitchRow) => {
    const o = byOpp.get(p.opportunity_id);
    return o ? { summary: o.request_summary, detail: o.request_detail, internalNotes: o.internal_notes, sourceLink: o.source_link, providerResultId: o.provider_result_id } : undefined;
  };

  return (
    <section aria-labelledby="pitches-title" className="space-y-4">
      {!entityId && (
        <div className="space-y-1">
          <h2 id="pitches-title" className="text-lg font-semibold">Pitches</h2>
          <p className="text-sm text-muted-foreground">
            Each opportunity matched to an expert. The expert approves their own pitch on their private page; nothing is submitted until they do.
          </p>
        </div>
      )}
      {!entityId && summary.data && <SummaryStrip s={summary.data} />}
      {rows.length === 0 ? (
        <EmptyCard>No pitches yet. Agents match experts to opportunities; they will show here.</EmptyCard>
      ) : (
        <RecordTable
          name="Pitches"
          rows={rows}
          getId={(r) => r.id}
          columns={entityId ? EXPERT_COLUMNS : COLUMNS}
          stackDetail={Boolean(entityId)}
          searchText={(r) => `${r.expert_name} ${r.outlet ?? ""} ${r.opportunity_title}`}
          filters={[
            { key: "stage", label: "Filter by stage", allLabel: "All stages", value: (r) => r.stage, options: PITCH_STAGES.map((s) => ({ value: s, label: PITCH_STAGE_LABELS[s] })) },
            { key: "provider", label: "Filter by provider", allLabel: "All providers", value: (r) => r.provider, options: PROVIDERS.map((p) => ({ value: p, label: PROVIDER_LABELS[p] })) },
          ]}
          initialSort={{ key: "deadline", direction: "asc" }}
          exportable
          emptyText="No pitches yet."
          detailLabel="Pitch details"
          detail={(row, onClose) => <PitchPanel key={row.id + row.updated_at} pitch={row} onClose={onClose} opportunityDetail={detailFor(row)} />}
        />
      )}
    </section>
  );
}

