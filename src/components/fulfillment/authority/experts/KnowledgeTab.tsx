import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useFulfillmentMutation } from "@/hooks/useFulfillmentEdits";
import { useExpertKnowledge, useInterviews } from "@/hooks/useInterviews";
import { editError } from "@/lib/fulfillment/edits";
import {
  ITEM_TYPES, KNOWLEDGE_GROUP_LABELS, KNOWLEDGE_GROUP_ORDER, SENSITIVITIES, groupOf, knowledgeActionsFor, knowledgeStatusLine, labelIn,
  type KnowledgeGroup, type KnowledgeRow,
} from "@/lib/fulfillment/interviews";
import { formatDate } from "@/lib/fulfillment/records";
import { TonePill, type Tone } from "../../shared/badges";
import { None } from "../../shared/DetailPanel";
import { AddButton } from "../../shared/edit/RecordTools";
import { useEditScope } from "../../shared/edit/scope";
import { ErrorCard, LoadingCard } from "../../shared/states";

const GROUP_TONE: Record<KnowledgeGroup, Tone> = { proposed: "neutral", waiting_expert: "amber", usable: "green", rejected: "dashed" };

type Mode = "none" | "reject" | "edit";

function ItemCard({ item, canEdit }: { item: KnowledgeRow; canEdit: boolean }) {
  const { clientId } = useEditScope();
  const review = useFulfillmentMutation(clientId, "review_knowledge_item");
  const update = useFulfillmentMutation(clientId, "update_knowledge_item");
  const [mode, setMode] = useState<Mode>("none");
  const [reason, setReason] = useState("");
  const [text, setText] = useState(item.statement);
  const [topic, setTopic] = useState(item.topic ?? "");
  const [type, setType] = useState(item.item_type);
  const [sens, setSens] = useState<string>(item.sensitivity);
  const [error, setError] = useState<string | null>(null);
  const actions = canEdit ? knowledgeActionsFor(item) : [];
  const can = (a: (typeof actions)[number]) => actions.includes(a);
  const group = groupOf(item);
  const busy = review.isPending || update.isPending;
  const base = { item_id: item.id, expected_updated_at: item.updated_at };
  const fail = (e: unknown) => setError(editError(e).message);
  const textChanged = text.trim() !== item.statement.trim();

  const act = (action: "confirm" | "ask_expert", done: string) => {
    setError(null);
    review.mutate({ ...base, action }, { onSuccess: () => toast.success(done), onError: fail });
  };

  return (
    <li className="min-w-0 space-y-2 rounded-md border p-2.5" aria-label={`Statement: ${item.statement.slice(0, 80)}`}>
      <p className="max-w-prose whitespace-pre-line break-words text-sm font-medium">{item.statement}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <TonePill tone={GROUP_TONE[group]}>{KNOWLEDGE_GROUP_LABELS[group].split(",")[0]}</TonePill>
        {item.topic && <TonePill>{item.topic}</TonePill>}
        <TonePill>{labelIn(ITEM_TYPES, item.item_type)}</TonePill>
        {item.sensitivity !== "public" && <TonePill tone={item.sensitivity === "never" ? "red" : "amber"}>{labelIn(SENSITIVITIES, item.sensitivity)}</TonePill>}
      </div>
      <p className="text-sm text-muted-foreground">{knowledgeStatusLine(item)}</p>
      {item.team_confirmed_at && (
        <p className="text-xs text-muted-foreground">
          Team: {item.team_confirmed_by_name ?? "a team member"}, {formatDate(item.team_confirmed_at)}.
          {item.expert_confirmed_at ? ` Expert: typed "${item.expert_confirmed_name}", ${formatDate(item.expert_confirmed_at)}.` : ""}
        </p>
      )}
      {item.interview_title && <p className="text-xs text-muted-foreground">From the interview "{item.interview_title}"{item.interview_date ? `, ${formatDate(item.interview_date)}` : ""}.</p>}
      {item.source_excerpt && (
        <details className="max-w-prose">
          <summary className="cursor-pointer text-sm font-medium text-primary underline underline-offset-2">Show the passage it came from</summary>
          <blockquote className="mt-1.5 whitespace-pre-line border-l-4 pl-3 text-sm text-muted-foreground">{item.source_excerpt}</blockquote>
        </details>
      )}

      {mode === "reject" && (
        <div className="space-y-2 rounded-md bg-muted/40 p-2" role="group" aria-label="Reject this statement">
          <Label htmlFor={`rj-${item.id}`}>Why? (optional)</Label>
          <Textarea id={`rj-${item.id}`} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} />
          <div className="flex gap-2">
            <Button type="button" size="sm" disabled={busy}
              onClick={() => { setError(null); review.mutate({ ...base, action: "reject", reason: reason.trim() || undefined }, { onSuccess: () => { toast.success("Statement rejected."); setMode("none"); }, onError: fail }); }}>
              Reject statement
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setMode("none")}>Cancel</Button>
          </div>
        </div>
      )}

      {mode === "edit" && (
        <div className="space-y-2 rounded-md bg-muted/40 p-2" role="group" aria-label="Edit this statement">
          <Label htmlFor={`ed-${item.id}`}>Statement</Label>
          <Textarea id={`ed-${item.id}`} rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} />
          {textChanged && item.team_status !== "proposed" && (
            <p role="note" className="text-sm text-amber-800 dark:text-amber-300">Changing the words clears both confirmations. The team and the expert will each have to confirm it again.</p>
          )}
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor={`ed-topic-${item.id}`}>Topic</Label>
              <Input id={`ed-topic-${item.id}`} value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={200} />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`ed-type-${item.id}`}>Type</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger id={`ed-type-${item.id}`}><SelectValue /></SelectTrigger>
                <SelectContent>{ITEM_TYPES.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor={`ed-sens-${item.id}`}>How it may be used</Label>
              <Select value={sens} onValueChange={setSens}>
                <SelectTrigger id={`ed-sens-${item.id}`}><SelectValue /></SelectTrigger>
                <SelectContent>{SENSITIVITIES.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex gap-2">
            <Button type="button" size="sm" disabled={busy || text.trim() === ""}
              onClick={() => { setError(null); update.mutate({ ...base, statement: text.trim(), topic: topic.trim(), item_type: type, sensitivity: sens }, { onSuccess: () => { toast.success("Statement saved."); setMode("none"); }, onError: fail }); }}>
              Save statement
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => { setMode("none"); setText(item.statement); }}>Cancel</Button>
          </div>
        </div>
      )}

      {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
      {mode === "none" && actions.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {can("confirm") && <Button type="button" size="sm" disabled={busy} onClick={() => act("confirm", "Statement confirmed by the team.")}>Confirm</Button>}
          {can("ask_expert") && <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => act("ask_expert", "The expert will see this on their page.")}>Ask the expert</Button>}
          {can("reject") && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setMode("reject")}>Reject</Button>}
          {can("edit") && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setMode("edit")}>Edit</Button>}
        </div>
      )}
    </li>
  );
}

function AddStatement({ entityId, onDone }: { entityId: string; onDone: () => void }) {
  const { clientId } = useEditScope();
  const { data: interviews } = useInterviews(clientId, entityId);
  const propose = useFulfillmentMutation<{ created: unknown[]; existing: unknown[]; skipped: { reason: string }[] }>(clientId, "propose_knowledge_items");
  const [statement, setStatement] = useState("");
  const [topic, setTopic] = useState("");
  const [type, setType] = useState("fact");
  const [interview, setInterview] = useState("none");
  const [excerpt, setExcerpt] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    setError(null);
    const body: Record<string, unknown> = { entity_id: entityId, items: [{ statement: statement.trim(), item_type: type, ...(topic.trim() ? { topic: topic.trim() } : {}), ...(excerpt.trim() ? { source_excerpt: excerpt.trim() } : {}) }] };
    if (interview !== "none") body.interview_id = interview;
    propose.mutate(body, {
      onSuccess: (r) => {
        if (r.skipped?.length) setError(r.skipped[0].reason === "excerpt_not_in_transcript" ? "That passage is not in the interview's transcript. Copy it exactly, or leave it out." : "That statement could not be added.");
        else if (r.existing?.length) setError("This statement is already on the list.");
        else { toast.success("Statement added as proposed."); onDone(); }
      },
      onError: (e) => setError(editError(e).message),
    });
  };

  return (
    <form className="space-y-3 rounded-lg border bg-muted/30 p-3" aria-label="Add a statement" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="space-y-1.5">
        <Label htmlFor="ks-text">Statement (the words as they would be used)</Label>
        <Textarea id="ks-text" rows={3} value={statement} onChange={(e) => setStatement(e.target.value)} maxLength={4000} />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5"><Label htmlFor="ks-topic">Topic</Label><Input id="ks-topic" value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={200} /></div>
        <div className="space-y-1.5">
          <Label htmlFor="ks-type">Type</Label>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger id="ks-type"><SelectValue /></SelectTrigger>
            <SelectContent>{ITEM_TYPES.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ks-iv">From the interview</Label>
          <Select value={interview} onValueChange={setInterview}>
            <SelectTrigger id="ks-iv"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No interview</SelectItem>
              {(interviews ?? []).map((i) => <SelectItem key={i.id} value={i.id}>{i.title}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      {interview !== "none" && (
        <div className="space-y-1.5">
          <Label htmlFor="ks-excerpt">The passage of the transcript it came from (optional, must match the transcript)</Label>
          <Textarea id="ks-excerpt" rows={2} value={excerpt} onChange={(e) => setExcerpt(e.target.value)} maxLength={4000} />
        </div>
      )}
      {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={propose.isPending || statement.trim() === ""}>Add statement</Button>
        <Button type="button" size="sm" variant="outline" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}

export function KnowledgeTab({ clientId, entityId }: { clientId: string; entityId: string }) {
  const { canEdit } = useEditScope();
  const { data, isLoading, isError, refetch, isFetching } = useExpertKnowledge(clientId, entityId);
  const [adding, setAdding] = useState(false);

  if (isLoading) return <LoadingCard label="Loading the statements" />;
  if (isError || !data) return <ErrorCard title="The statements could not be loaded." onRetry={() => refetch()} retrying={isFetching} />;

  const groups = KNOWLEDGE_GROUP_ORDER.map((g) => [g, data.items.filter((i) => groupOf(i) === g)] as const);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        What this expert has said or holds, proposed from interviews. A statement can be used in a pitch only when a person on the team and
        the expert have both confirmed it. Changing its words clears both. An agent can propose a statement but never confirm one.
      </p>
      {canEdit && <div><AddButton label="Add a statement" onClick={() => setAdding(true)} /></div>}
      {adding && <AddStatement entityId={entityId} onDone={() => setAdding(false)} />}
      {data.items.length === 0 && !adding ? (
        <None>No statements yet. Add an interview with a transcript; an agent can then propose statements from it, or you can add one yourself.</None>
      ) : (
        groups.map(([g, items]) => (
          <section key={g} aria-label={KNOWLEDGE_GROUP_LABELS[g]} className="space-y-2">
            <h4 className="flex items-baseline gap-2 text-sm font-semibold">
              {KNOWLEDGE_GROUP_LABELS[g]}
              <span className="rounded-full bg-muted px-2 text-xs font-medium text-muted-foreground">{items.length}</span>
            </h4>
            {items.length === 0 ? (
              <p className="text-sm text-muted-foreground">None.</p>
            ) : (
              <ul className="space-y-2">{items.map((i) => <ItemCard key={`${i.id}:${i.updated_at}`} item={i} canEdit={canEdit} />)}</ul>
            )}
          </section>
        ))
      )}
    </div>
  );
}
