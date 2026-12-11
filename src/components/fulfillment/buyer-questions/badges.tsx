import { CheckCircle2, CircleDashed, CircleSlash, Eye, HelpCircle, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  COVERAGE_LABELS,
  EVIDENCE_LABELS,
  NO_EVIDENCE_LABEL,
  RELATION_STATE_LABELS,
  type CoverageState,
  type EvidenceType,
  type RelationState,
} from "@/lib/fulfillment/buyerQuestionMap";

interface CoverageStyle {
  icon: LucideIcon;
  /** Badge colours. */
  badge: string;
  /** Left edge of a question card. */
  edge: string;
}

/**
 * Each state has its own icon and label, so colour is never the only cue.
 * "unknown" is deliberately neutral and dashed: it is not a gap.
 */
export const COVERAGE_STYLES: Record<CoverageState, CoverageStyle> = {
  unknown: {
    icon: HelpCircle,
    badge: "border-dashed border-muted-foreground/50 bg-background text-muted-foreground",
    edge: "border-l-muted-foreground/30",
  },
  unanswered: {
    icon: CircleSlash,
    badge: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200",
    edge: "border-l-red-500",
  },
  partial: {
    icon: CircleDashed,
    badge: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
    edge: "border-l-amber-500",
  },
  adequate: {
    icon: CheckCircle2,
    badge:
      "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
    edge: "border-l-emerald-500",
  },
  needs_review: {
    icon: Eye,
    badge: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200",
    edge: "border-l-sky-500",
  },
};

const pill = "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap";

export function CoverageBadge({ state, className }: { state: CoverageState; className?: string }) {
  const style = COVERAGE_STYLES[state];
  const Icon = style.icon;
  return (
    <span className={cn(pill, style.badge, className)}>
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {COVERAGE_LABELS[state]}
    </span>
  );
}

export function evidenceLabel(type: EvidenceType | null): string {
  return type ? EVIDENCE_LABELS[type] : NO_EVIDENCE_LABEL;
}

/** Verified links are solid; proposed links are dashed and always labelled. */
export function RelationStateBadge({ state, className }: { state: RelationState; className?: string }) {
  return (
    <span
      className={cn(
        pill,
        state === "verified"
          ? "border-foreground/40 bg-background text-foreground"
          : "border-dashed border-foreground/50 bg-muted text-muted-foreground",
        className,
      )}
    >
      {RELATION_STATE_LABELS[state]}
    </span>
  );
}
