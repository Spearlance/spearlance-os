import { useId, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useDecideApproval } from "@/hooks/useFulfillmentWork";
import { actionScopeLabel, fulfillmentErrorMessage, type ApprovalRow } from "@/lib/fulfillment/work";
import { InlineError } from "./badges";

interface Props {
  clientId: string | undefined;
  approval: ApprovalRow;
  taskTitle: string;
}

/**
 * Approve / Reject for one pending approval. Nothing is sent until the person
 * confirms a dialog that restates the action and the exact target.
 */
export function ApprovalDecision({ clientId, approval, taskTitle }: Props) {
  const reasonId = useId();
  const [choice, setChoice] = useState<"approve" | "reject" | null>(null);
  const [reason, setReason] = useState("");
  const decide = useDecideApproval(clientId);

  const action = actionScopeLabel(approval.action_scope);
  const approving = choice === "approve";

  const open = (next: "approve" | "reject") => {
    decide.reset();
    setReason("");
    setChoice(next);
  };

  const confirm = () => {
    if (!choice || decide.isPending) return;
    decide.mutate(
      { approvalId: approval.id, approve: choice === "approve", reason },
      { onSettled: () => setChoice(null) },
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => open("approve")} disabled={decide.isPending}>
          Approve
        </Button>
        <Button size="sm" variant="outline" onClick={() => open("reject")} disabled={decide.isPending}>
          Reject
        </Button>
      </div>
      {decide.isError && <InlineError message={fulfillmentErrorMessage(decide.error)} />}

      <AlertDialog open={choice !== null} onOpenChange={(isOpen) => !isOpen && !decide.isPending && setChoice(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{approving ? "Approve this action?" : "Reject this action?"}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  {approving ? "You are approving" : "You are rejecting"} this request for the task "{taskTitle}".
                </p>
                <dl className="space-y-1 rounded-md border bg-muted/40 p-3 text-foreground">
                  <div className="flex gap-2">
                    <dt className="w-16 shrink-0 text-muted-foreground">Action</dt>
                    <dd className="min-w-0 break-words font-medium">{action}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-16 shrink-0 text-muted-foreground">Target</dt>
                    <dd className="min-w-0 break-all font-medium">{approval.target}</dd>
                  </div>
                </dl>
                <p>
                  {approving
                    ? "Approving lets this exact action go ahead. It cannot be undone from this screen."
                    : "Rejecting means this action will not go ahead. It cannot be undone from this screen."}
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor={reasonId}>Reason (optional)</Label>
            <Textarea
              id={reasonId}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              maxLength={2000}
              disabled={decide.isPending}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={decide.isPending}>Cancel</AlertDialogCancel>
            <Button onClick={confirm} disabled={decide.isPending} variant={approving ? "default" : "destructive"}>
              {decide.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
              {approving ? "Yes, approve" : "Yes, reject"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
