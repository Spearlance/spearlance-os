import {
  BadgeCheck,
  CircleDashed,
  CircleHelp,
  Clock,
  Database,
  Lightbulb,
  SearchX,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { relationStateLabel, verificationLabel, type VerificationStatus } from "@/lib/fulfillment/records";

export const pill = "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap";

export const TONES = {
  neutral: "border-muted-foreground/40 bg-background text-muted-foreground",
  dashed: "border-dashed border-muted-foreground/50 bg-background text-muted-foreground",
  red: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200",
  amber: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  green:
    "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  sky: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200",
} as const;
export type Tone = keyof typeof TONES;

/** A labelled pill. The words carry the meaning; the colour and icon only support them. */
export function TonePill({
  tone = "neutral",
  icon: Icon,
  children,
  className,
}: {
  tone?: Tone;
  icon?: LucideIcon;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={cn(pill, TONES[tone], className)}>
      {Icon && <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />}
      {children}
    </span>
  );
}

const VERIFICATION_STYLES: Record<VerificationStatus, { icon: LucideIcon; tone: Tone }> = {
  verified: { icon: BadgeCheck, tone: "green" },
  self_reported: { icon: UserRound, tone: "neutral" },
  provider_reported: { icon: Database, tone: "neutral" },
  inferred: { icon: CircleDashed, tone: "dashed" },
  needs_review: { icon: CircleHelp, tone: "amber" },
  not_found: { icon: SearchX, tone: "red" },
  stale: { icon: Clock, tone: "dashed" },
};

/** How far a record can be trusted. Only "Verified" is green; a record with no status reads "Needs review". */
export function VerificationBadge({ status, className }: { status: string | null | undefined; className?: string }) {
  const style = VERIFICATION_STYLES[(status || "needs_review") as VerificationStatus] ?? {
    icon: CircleHelp,
    tone: "neutral" as Tone,
  };
  return (
    <TonePill tone={style.tone} icon={style.icon} className={className}>
      {verificationLabel(status)}
    </TonePill>
  );
}

/** Verified links are solid; proposed links are dashed and always labelled. */
export function LinkStateBadge({ state, className }: { state: string; className?: string }) {
  return state === "verified" ? (
    <TonePill tone="neutral" icon={BadgeCheck} className={cn("border-foreground/40 text-foreground", className)}>
      {relationStateLabel(state)}
    </TonePill>
  ) : (
    <TonePill tone="dashed" icon={Lightbulb} className={className}>
      {relationStateLabel(state)}
    </TonePill>
  );
}
