import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Circle,
  CloudOff,
  ExternalLink,
  Hourglass,
  Link2,
  SearchCheck,
  ShieldAlert,
  Undo2,
  UserCheck,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  clickUpTaskLink,
  highRiskLabel,
  syncStateLabel,
  workStateLabel,
  type SyncState,
  type TaskRow,
  type WorkState,
} from "@/lib/fulfillment/work";

const pill = "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap";

const NEUTRAL = "border-muted-foreground/40 bg-background text-muted-foreground";
const RED = "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200";
const AMBER = "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200";
const GREEN =
  "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200";
const SKY = "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200";

/** Every state has its own icon and words, so colour is never the only cue. */
const WORK_STYLES: Record<WorkState, { icon: LucideIcon; badge: string }> = {
  open: { icon: Circle, badge: NEUTRAL },
  in_qa: { icon: SearchCheck, badge: SKY },
  qa_failed: { icon: Undo2, badge: RED },
  awaiting_approval: { icon: UserCheck, badge: AMBER },
  complete: { icon: CheckCircle2, badge: GREEN },
  cancelled: { icon: Ban, badge: cn(NEUTRAL, "border-dashed") },
};

const SYNC_STYLES: Record<SyncState, { icon: LucideIcon; badge: string }> = {
  pending: { icon: Hourglass, badge: cn(NEUTRAL, "border-dashed") },
  confirmed: { icon: Link2, badge: NEUTRAL },
  dead: { icon: CloudOff, badge: RED },
};

export function WorkStateBadge({ state, className }: { state: string; className?: string }) {
  const style = WORK_STYLES[state as WorkState] ?? { icon: Circle, badge: NEUTRAL };
  const Icon = style.icon;
  return (
    <span className={cn(pill, style.badge, className)}>
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {workStateLabel(state)}
    </span>
  );
}

/** Whether the task has reached ClickUp. Text only; the link is rendered separately. */
export function SyncStateBadge({ state, className }: { state: string; className?: string }) {
  const style = SYNC_STYLES[state as SyncState] ?? { icon: Hourglass, badge: NEUTRAL };
  const Icon = style.icon;
  return (
    <span className={cn(pill, style.badge, className)}>
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {syncStateLabel(state)}
    </span>
  );
}

export function HighRiskBadge({
  task,
  className,
}: {
  task: Pick<TaskRow, "risk_level" | "action_scope">;
  className?: string;
}) {
  const label = highRiskLabel(task);
  if (!label) return null;
  return (
    <span className={cn(pill, RED, className)}>
      <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}

/** Opens the task in ClickUp in a new tab. Renders nothing unless the task is confirmed there with a valid link. */
export function ClickUpTaskLink({
  task,
  className,
}: {
  task: Pick<TaskRow, "sync_state" | "clickup_task_url" | "title">;
  className?: string;
}) {
  const href = clickUpTaskLink(task);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open "${task.title}" in ClickUp (opens in a new tab)`}
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium text-primary underline underline-offset-2",
        className,
      )}
    >
      Open in ClickUp
      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
    </a>
  );
}

export function InlineError({ message, className }: { message: string; className?: string }) {
  return (
    <p role="alert" className={cn("flex items-start gap-2 text-sm text-destructive", className)}>
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{message}</span>
    </p>
  );
}
