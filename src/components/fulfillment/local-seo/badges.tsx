import { Ban, CheckCircle2, CircleHelp, KeyRound, PencilLine, Send, ShieldCheck, ShieldQuestion, XCircle, type LucideIcon } from "lucide-react";
import { gbpStatusLabel, postStateLabel } from "@/lib/fulfillment/localSeo";
import { TonePill, type Tone } from "../shared/badges";

const GBP_STATUS_STYLES: Record<string, { icon: LucideIcon; tone: Tone }> = {
  verified: { icon: ShieldCheck, tone: "green" },
  unverified: { icon: ShieldQuestion, tone: "amber" },
  suspended: { icon: Ban, tone: "red" },
  needs_access: { icon: KeyRound, tone: "amber" },
  unknown: { icon: CircleHelp, tone: "dashed" },
};

/** The state Google shows for the listing, as last observed. Not the same as how far our record is verified. */
export function GbpStatusBadge({ status }: { status: string | null | undefined }) {
  const style = GBP_STATUS_STYLES[status ?? "unknown"] ?? GBP_STATUS_STYLES.unknown;
  return (
    <TonePill tone={style.tone} icon={style.icon}>
      {gbpStatusLabel(status ?? "unknown")}
    </TonePill>
  );
}

const POST_STATE_STYLES: Record<string, { icon: LucideIcon; tone: Tone }> = {
  draft: { icon: PencilLine, tone: "dashed" },
  ready_for_review: { icon: Send, tone: "amber" },
  approved: { icon: CheckCircle2, tone: "sky" },
  published: { icon: CheckCircle2, tone: "green" },
  rejected: { icon: XCircle, tone: "red" },
};

export function PostStateBadge({ state }: { state: string }) {
  const style = POST_STATE_STYLES[state] ?? { icon: CircleHelp, tone: "neutral" as Tone };
  return (
    <TonePill tone={style.tone} icon={style.icon}>
      {postStateLabel(state)}
    </TonePill>
  );
}
