import {
  Ban,
  CheckCircle2,
  CircleDashed,
  CircleDollarSign,
  CircleHelp,
  Eye,
  KeyRound,
  Lightbulb,
  Pause,
  Play,
  Send,
  Trash2,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { accessStateLabel, campaignStatusLabel, changeStateLabel } from "@/lib/fulfillment/googleAds";
import { TonePill, type Tone } from "../shared/badges";

type Style = { icon: LucideIcon; tone: Tone };
const UNKNOWN: Style = { icon: CircleHelp, tone: "dashed" };

const ACCESS_STYLES: Record<string, Style> = {
  not_requested: { icon: CircleDashed, tone: "dashed" },
  requested: { icon: Send, tone: "amber" },
  read_only: { icon: Eye, tone: "sky" },
  managed: { icon: KeyRound, tone: "green" },
  unknown: UNKNOWN,
};

/** What access Spearlance has to the account, as a person recorded it. Not a live check. */
export function AccessStateBadge({ state }: { state: string | null | undefined }) {
  const style = ACCESS_STYLES[state ?? "unknown"] ?? UNKNOWN;
  return (
    <TonePill tone={style.tone} icon={style.icon}>
      {accessStateLabel(state ?? "unknown")}
    </TonePill>
  );
}

const CAMPAIGN_STYLES: Record<string, Style> = {
  enabled: { icon: Play, tone: "green" },
  paused: { icon: Pause, tone: "amber" },
  removed: { icon: Trash2, tone: "red" },
  unknown: UNKNOWN,
};

/** The campaign status as last observed. Not a live reading. */
export function CampaignStatusBadge({ status }: { status: string | null | undefined }) {
  const style = CAMPAIGN_STYLES[status ?? "unknown"] ?? UNKNOWN;
  return (
    <TonePill tone={style.tone} icon={style.icon}>
      {campaignStatusLabel(status ?? "unknown")}
    </TonePill>
  );
}

const CHANGE_STYLES: Record<string, Style> = {
  proposed: { icon: Lightbulb, tone: "amber" },
  approved: { icon: CheckCircle2, tone: "sky" },
  rejected: { icon: XCircle, tone: "red" },
  applied: { icon: CheckCircle2, tone: "green" },
  cancelled: { icon: Ban, tone: "dashed" },
};

export function ChangeStateBadge({ state }: { state: string }) {
  const style = CHANGE_STYLES[state] ?? UNKNOWN;
  return (
    <TonePill tone={style.tone} icon={style.icon}>
      {changeStateLabel(state)}
    </TonePill>
  );
}

/** Marks a change that can raise or start spend. Always in words, never colour alone. */
export function AffectsSpendBadge() {
  return (
    <TonePill tone="red" icon={CircleDollarSign} className="border-2 font-semibold">
      Affects spend
    </TonePill>
  );
}
