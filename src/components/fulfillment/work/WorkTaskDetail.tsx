import { useEffect, useState, type ReactNode } from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useWorkTaskDetail } from "@/hooks/useFulfillmentWork";
import {
  actionScopeLabel,
  actorKindLabel,
  approvalStatusLabel,
  canDecideApproval,
  canDecideQa,
  checksList,
  deadSyncError,
  formatDateTime,
  outboxKindLabel,
  outboxStateLabel,
  qaStateLabel,
  receiptResultLabel,
  type TaskRow,
} from "@/lib/fulfillment/work";
import { ApprovalDecision } from "./ApprovalDecision";
import { ClickUpTaskLink, HighRiskBadge, InlineError, SyncStateBadge, WorkStateBadge } from "./badges";
import { QaDecision } from "./QaDecision";

interface Props {
  clientId: string | undefined;
  task: TaskRow | null;
  onClose: () => void;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0 space-y-2">
      <h4 className="text-sm font-semibold">{title}</h4>
      {children}
    </section>
  );
}

const None = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>;

const itemClass = "min-w-0 space-y-1 rounded-md border p-3 text-sm";
const metaClass = "text-xs text-muted-foreground";

/** Re-reads the clock now and then so an approval that expires while the screen is open loses its buttons. */
function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** Everything recorded against one task, plus the two decisions a person can make here. */
export function WorkTaskDetail({ clientId, task, onClose }: Props) {
  const { data, isLoading, isError, refetch, isFetching } = useWorkTaskDetail(clientId, task?.id ?? null);
  const now = useNow();

  if (!task) {
    return (
      <Card>
        <CardContent className="pt-6 text-sm text-muted-foreground">
          Select a task to see what was done, the checks, the approvals and whether it reached ClickUp.
        </CardContent>
      </Card>
    );
  }

  const syncError = data ? deadSyncError(data.outbox) : null;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0">
        <div className="min-w-0 space-y-2">
          <CardTitle id="work-task-detail-title" className="break-words text-base leading-snug">
            {task.title}
          </CardTitle>
          <div className="flex flex-wrap items-center gap-1.5">
            <WorkStateBadge state={task.work_state} />
            <SyncStateBadge state={task.sync_state} />
            <HighRiskBadge task={task} />
            <ClickUpTaskLink task={task} />
          </div>
        </div>
        <Button variant="ghost" size="icon" className="shrink-0" onClick={onClose} aria-label="Close task details">
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </CardHeader>
      <CardContent className="space-y-5">
        <Section title="Acceptance criteria">
          <p className="whitespace-pre-wrap break-words text-sm">{task.acceptance_criteria}</p>
        </Section>

        <Section title="Description">
          {task.description ? (
            <p className="whitespace-pre-wrap break-words text-sm">{task.description}</p>
          ) : (
            <None>No description was recorded.</None>
          )}
        </Section>

        {task.sync_state === "dead" && (
          <Section title="Why it could not be sent to ClickUp">
            {syncError ? (
              <p className="whitespace-pre-wrap break-words text-sm">{syncError}</p>
            ) : (
              <None>{isLoading ? "Loading" : "No error text was recorded."}</None>
            )}
          </Section>
        )}

        {isLoading && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-busy="true">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Loading task history
          </p>
        )}

        {isError && (
          <div className="space-y-2">
            <InlineError message="The history for this task could not be loaded. Nothing is shown because the data did not load." />
            <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
              Try again
            </Button>
          </div>
        )}

        {data && (
          <>
            <Section title="Approvals">
              {data.approvals.length === 0 ? (
                <None>No approval has been asked for.</None>
              ) : (
                <ul className="space-y-2">
                  {data.approvals.map((approval) => (
                    <li key={approval.id} className={itemClass} data-testid={`approval-${approval.id}`}>
                      <p className="font-medium">
                        {approvalStatusLabel(approval, now)}
                        <span className="font-normal text-muted-foreground">
                          {" · "}
                          {actionScopeLabel(approval.action_scope)}
                        </span>
                      </p>
                      <p className="break-all">
                        <span className="text-muted-foreground">Target: </span>
                        {approval.target}
                      </p>
                      <p className={metaClass}>
                        Asked {formatDateTime(approval.created_at)} ·{" "}
                        {approval.state === "pending" ? "Expires" : "Expiry"} {formatDateTime(approval.expires_at)}
                        {approval.decided_at ? ` · Decided ${formatDateTime(approval.decided_at)}` : ""}
                      </p>
                      {approval.reason && (
                        <p className="whitespace-pre-wrap break-words">
                          <span className="text-muted-foreground">Reason: </span>
                          {approval.reason}
                        </p>
                      )}
                      {canDecideApproval(approval, now) && (
                        <div className="pt-1">
                          <ApprovalDecision clientId={clientId} approval={approval} taskTitle={task.title} />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title="Checks">
              {data.qaRequests.length === 0 ? (
                <None>No check has been asked for.</None>
              ) : (
                <ul className="space-y-2">
                  {data.qaRequests.map((qa) => {
                    const checks = checksList(qa.checks);
                    return (
                      <li key={qa.id} className={itemClass} data-testid={`qa-${qa.id}`}>
                        <p className="font-medium">{qaStateLabel(qa.state)}</p>
                        <p className={metaClass}>
                          Asked {formatDateTime(qa.created_at)}
                          {qa.decided_at ? ` · Decided ${formatDateTime(qa.decided_at)}` : ""}
                        </p>
                        {qa.result_notes && (
                          <p className="whitespace-pre-wrap break-words">
                            <span className="text-muted-foreground">Notes: </span>
                            {qa.result_notes}
                          </p>
                        )}
                        {checks.length > 0 && (
                          <ul className="list-disc space-y-0.5 pl-5">
                            {checks.map((check, index) => (
                              <li key={index} className="break-words">
                                {check}
                              </li>
                            ))}
                          </ul>
                        )}
                        {canDecideQa(qa) && (
                          <div className="pt-1">
                            <QaDecision clientId={clientId} qaRequest={qa} />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>

            <Section title="Work done">
              {data.receipts.length === 0 ? (
                <None>No work has been recorded on this task yet.</None>
              ) : (
                <ul className="space-y-2">
                  {data.receipts.map((receipt) => (
                    <li key={receipt.id} className={itemClass}>
                      <p className="font-medium">
                        {receiptResultLabel(receipt.result)}
                        <span className="font-normal text-muted-foreground">
                          {" · by "}
                          {actorKindLabel(receipt.actor_kind)}
                        </span>
                      </p>
                      <p className="whitespace-pre-wrap break-words">{receipt.summary}</p>
                      <p className={metaClass}>{formatDateTime(receipt.created_at)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title="ClickUp sync">
              {data.outbox.length === 0 ? (
                <None>Nothing has been queued for ClickUp.</None>
              ) : (
                <ul className="space-y-2">
                  {data.outbox.map((row) => (
                    <li key={row.id} className={itemClass}>
                      <p className="font-medium">
                        {outboxKindLabel(row.kind)}
                        <span className="font-normal text-muted-foreground">
                          {" · "}
                          {outboxStateLabel(row.state)}
                        </span>
                      </p>
                      <p className={metaClass}>
                        {row.attempts} of {row.max_attempts} attempts · Updated {formatDateTime(row.updated_at)}
                      </p>
                      {row.last_error && (
                        <p className="whitespace-pre-wrap break-words">
                          <span className="text-muted-foreground">Last error: </span>
                          {row.last_error}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </>
        )}
      </CardContent>
    </Card>
  );
}
