import { useEffect, useState, type ReactNode } from "react";
import { Hourglass, Loader2, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useWorkTaskDetail } from "@/hooks/useFulfillmentWork";
import { useTaskAssignees, useTaskHistory } from "@/hooks/useTaskLifecycle";
import {
  commentsFromHistory,
  editSyncSummary,
  formatDueDate,
  isTaskEditable,
  type LifecycleTask,
} from "@/lib/fulfillment/taskLifecycle";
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
  workStateLabel,
} from "@/lib/fulfillment/work";
import { ApprovalAction } from "./ApprovalAction";
import { ApprovalDecision } from "./ApprovalDecision";
import { ClickUpTaskLink, HighRiskBadge, InlineError, SyncStateBadge, WorkStateBadge } from "./badges";
import { QaDecision } from "./QaDecision";
import { TaskAssignees } from "./TaskAssignees";
import { TaskComments } from "./TaskComments";
import { TaskEditForm } from "./TaskEditForm";
import { TaskHistory } from "./TaskHistory";

interface Props {
  clientId: string | undefined;
  task: LifecycleTask | null;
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

/**
 * Everything recorded against one task. A person can approve or check work
 * here and, while the task is still open, edit it, assign it and comment on it.
 * Those changes are saved here and then sent on to ClickUp.
 */
export function WorkTaskDetail({ clientId, task, onClose }: Props) {
  const { data, isLoading, isError, refetch, isFetching } = useWorkTaskDetail(clientId, task?.id ?? null);
  const history = useTaskHistory(clientId, task?.id ?? null);
  const people = useTaskAssignees(!!task);
  const [editing, setEditing] = useState(false);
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
  const editable = isTaskEditable(task);
  const showForm = editing && editable;
  const editSync = data ? editSyncSummary(data.outbox) : null;
  const lastChecked = history.data?.clickup_synced_at ?? task.clickup_synced_at;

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
        {showForm ? (
          <Section title="Edit task">
            <TaskEditForm clientId={clientId} task={task} onDone={() => setEditing(false)} />
          </Section>
        ) : (
          <>
            {editable ? (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
                Edit task
              </Button>
            ) : (
              <None>This task is {workStateLabel(task.work_state).toLowerCase()}, so it can no longer be edited or reassigned here.</None>
            )}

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

            <Section title="Due date">
              <p className="text-sm">{formatDueDate(task.due_date)}</p>
            </Section>
          </>
        )}

        <Section title="Assigned to">
          <TaskAssignees clientId={clientId} task={task} />
        </Section>

        {editSync && (editSync.waiting > 0 || editSync.failed > 0) && (
          <Section title="Changes made here">
            {editSync.waiting > 0 && (
              <p className="flex items-start gap-2 text-sm" role="status">
                <Hourglass className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {editSync.waiting === 1
                    ? "1 change made here is waiting to be sent to ClickUp."
                    : `${editSync.waiting} changes made here are waiting to be sent to ClickUp.`}{" "}
                  Until then, ClickUp still shows the earlier version.
                </span>
              </p>
            )}
            {editSync.failed > 0 && (
              <InlineError
                message={
                  editSync.failed === 1
                    ? "1 change made here could not be sent to ClickUp. See ClickUp sync below."
                    : `${editSync.failed} changes made here could not be sent to ClickUp. See ClickUp sync below.`
                }
              />
            )}
          </Section>
        )}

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
                      <ApprovalAction payload={approval.payload} executedAt={approval.executed_at} />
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

        <Section title="Comments">
          <TaskComments
            clientId={clientId}
            taskId={task.id}
            comments={history.data ? commentsFromHistory(history.data.events) : undefined}
          />
        </Section>

        <Section title="History">
          {history.isLoading && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-busy="true">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Loading
            </p>
          )}
          {history.isError && (
            <div className="space-y-2">
              <InlineError message="The comments and history for this task could not be loaded, so none are shown." />
              <Button variant="outline" size="sm" onClick={() => history.refetch()} disabled={history.isFetching}>
                Try again
              </Button>
            </div>
          )}
          {history.data && (
            <>
              <p className={metaClass}>
                {lastChecked
                  ? `This task was last read from ClickUp ${formatDateTime(lastChecked)}.`
                  : "This task has not been read from ClickUp yet."}
              </p>
              <TaskHistory events={history.data.events} assignees={people.data?.assignees} />
            </>
          )}
        </Section>
      </CardContent>
    </Card>
  );
}
