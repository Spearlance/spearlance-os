import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AgentScope } from "@/lib/agentChat/store";
import { type AgentFeedback, MemoryUnavailableError, decideFeedback, listFeedback } from "@/lib/agentChat/memory";

const KIND_LABEL: Record<AgentFeedback["kind"], string> = {
  correction: "Correction",
  approved_example: "Approved example",
  rejected_approach: "Rejected approach",
  preference: "Preference",
};

function FeedbackList({ view, state, open }: { view: AgentScope; state: "proposed" | "approved"; open: boolean }) {
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const query = useQuery({ queryKey: ["agent-feedback", view.userId, view.scope, state], queryFn: () => listFeedback(state, view.scope), enabled: open, retry: false, gcTime: 0 });
  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "approve" | "reject" | "retire" }) => decideFeedback(view.scope, id, decision),
    onMutate: () => setActionError(null),
    onError: (e: Error) => setActionError(e.message),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["agent-feedback"] }),
  });

  if (query.isLoading) {
    return (
      <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading
      </p>
    );
  }
  if (query.error) {
    return (
      <p className="py-6 text-sm text-muted-foreground">
        {query.error instanceof MemoryUnavailableError ? query.error.message : (query.error as Error).message}
      </p>
    );
  }
  const rows = query.data ?? [];
  if (rows.length === 0) {
    return (
      <p className="py-6 text-sm text-muted-foreground">
        {state === "proposed"
          ? "Nothing is waiting. When you give the agent feedback to remember, it appears here for approval."
          : "No approved feedback yet."}
      </p>
    );
  }
  return (
    <div className="space-y-3">
      {actionError && <p className="text-sm text-destructive">{actionError}</p>}
      {rows.map((f) => (
        <div key={f.id} className="rounded-lg border border-border p-3">
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
            <Badge variant="secondary">{KIND_LABEL[f.kind]}</Badge>
            <Badge variant="outline">{f.client_id ? "One client" : "Agency-wide"}</Badge>
            <span className="text-xs text-muted-foreground">
              {f.proposed_by_kind === "agent" ? "Proposed by the agent" : "Entered by staff"} on {new Date(f.created_at).toLocaleDateString()}
            </span>
          </div>
          <p className="whitespace-pre-wrap text-sm">{f.text}</p>
          <p className="mt-1 text-xs text-muted-foreground">Reason: {f.reason}</p>
          <div className="mt-2.5 flex gap-2">
            {state === "proposed" ? (
              <>
                <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: f.id, decision: "approve" })}>
                  <Check className="mr-1 h-3.5 w-3.5" /> Approve
                </Button>
                <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ id: f.id, decision: "reject" })}>
                  <X className="mr-1 h-3.5 w-3.5" /> Reject
                </Button>
              </>
            ) : (
              <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ id: f.id, decision: "retire" })}>
                Retire
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Where a person approves, rejects or retires what the agent has been asked to remember. */
export function AgentMemoryDialog({ view, label, open, onOpenChange }: { view: AgentScope; label: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col">
        <DialogHeader>
          <DialogTitle>Eve’s memory · {label}</DialogTitle>
          <DialogDescription>
            Eve applies this feedback to future work once a person approves it.
          </DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="proposed" className="flex min-h-0 flex-1 flex-col">
          <TabsList className="self-start">
            <TabsTrigger value="proposed">Waiting for approval</TabsTrigger>
            <TabsTrigger value="approved">Approved</TabsTrigger>
          </TabsList>
          <TabsContent value="proposed" className="min-h-0 flex-1 overflow-y-auto pr-1">
            <FeedbackList view={view} state="proposed" open={open} />
          </TabsContent>
          <TabsContent value="approved" className="min-h-0 flex-1 overflow-y-auto pr-1">
            <FeedbackList view={view} state="approved" open={open} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
