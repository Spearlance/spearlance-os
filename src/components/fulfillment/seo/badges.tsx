import {
  AlertOctagon,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  CheckCircle2,
  Circle,
  CircleDashed,
  Info,
  Minus,
  RotateCcw,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import {
  issueStateLabel,
  keywordStatusLabel,
  positionChangeLabel,
  severityLabel,
  type IssueState,
  type Severity,
} from "@/lib/fulfillment/seo";
import { TonePill, type Tone } from "../shared/badges";

const SEVERITY_STYLES: Record<Severity, { icon: LucideIcon; tone: Tone }> = {
  critical: { icon: AlertOctagon, tone: "red" },
  high: { icon: AlertTriangle, tone: "amber" },
  medium: { icon: Circle, tone: "sky" },
  low: { icon: Minus, tone: "neutral" },
  info: { icon: Info, tone: "dashed" },
};

export function SeverityBadge({ severity }: { severity: string }) {
  const style = SEVERITY_STYLES[severity as Severity] ?? { icon: Circle, tone: "neutral" as Tone };
  return (
    <TonePill tone={style.tone} icon={style.icon}>
      {severityLabel(severity)}
    </TonePill>
  );
}

/** "Came back" is the only state with a heavy red outline, so a regression stands out from an ordinary open issue. */
const ISSUE_STATE_STYLES: Record<IssueState, { icon: LucideIcon; tone: Tone; className?: string }> = {
  open: { icon: Circle, tone: "neutral" },
  in_progress: { icon: Wrench, tone: "sky" },
  regressed: { icon: RotateCcw, tone: "red", className: "border-2 font-semibold" },
  resolved: { icon: CheckCircle2, tone: "green" },
  ignored: { icon: Ban, tone: "dashed" },
};

export function IssueStateBadge({ state }: { state: string }) {
  const style = ISSUE_STATE_STYLES[state as IssueState] ?? { icon: Circle, tone: "neutral" as Tone };
  return (
    <TonePill tone={style.tone} icon={style.icon} className={style.className}>
      {issueStateLabel(state)}
    </TonePill>
  );
}

const KEYWORD_STATUS_TONES: Record<string, { icon: LucideIcon; tone: Tone }> = {
  tracked: { icon: CheckCircle2, tone: "green" },
  candidate: { icon: CircleDashed, tone: "dashed" },
  paused: { icon: Minus, tone: "neutral" },
  retired: { icon: Ban, tone: "dashed" },
};

export function KeywordStatusBadge({ status }: { status: string }) {
  const style = KEYWORD_STATUS_TONES[status] ?? { icon: Circle, tone: "neutral" as Tone };
  return (
    <TonePill tone={style.tone} icon={style.icon}>
      {keywordStatusLabel(status)}
    </TonePill>
  );
}

/** Up and down are worded as well as coloured. No reading is plain muted text, never a drop. */
export function PositionChange({ change, hasLatest }: { change: number | null; hasLatest: boolean }) {
  const label = positionChangeLabel(change, hasLatest);
  if (change === null || change === 0) return <span className="text-muted-foreground">{label}</span>;
  const Icon = change > 0 ? ArrowUp : ArrowDown;
  return (
    <span
      className={
        change > 0
          ? "inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300"
          : "inline-flex items-center gap-1 text-red-700 dark:text-red-300"
      }
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}
