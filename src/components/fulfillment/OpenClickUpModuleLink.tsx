import { useId } from "react";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  resolveClickUpModuleLink,
  type ClickUpListIds,
  type ClickUpMappingIds,
} from "@/lib/fulfillment/clickupLinks";

interface Props {
  mapping: ClickUpMappingIds | null | undefined;
  /** This client's ClickUp list for this module, when one is set. */
  list: ClickUpListIds | null | undefined;
  clientName: string | null | undefined;
  moduleLabel: string;
  isAdmin: boolean;
}

export const NO_CLICKUP_BOARD_TEXT = "No ClickUp board is mapped for this client yet";

const ADMIN_HINTS = {
  missing: "Set the ClickUp mapping in Admin, under this client's Fulfillment section.",
  unverified:
    "A ClickUp mapping is entered but it is not verified. Verify it in Admin, under this client's Fulfillment section.",
} as const;

/**
 * Opens the right place in ClickUp for this client and this module: the
 * module's own list, else the client's folder. With no verified mapping the
 * button is shown disabled and says why.
 */
export function OpenClickUpModuleLink({ mapping, list, clientName, moduleLabel, isAdmin }: Props) {
  const hintId = useId();
  const link = resolveClickUpModuleLink({ mapping, list, clientName, moduleLabel });

  if (link.kind === "none") {
    return (
      <div className="flex max-w-sm flex-col items-start gap-1 sm:items-end">
        <Button
          type="button"
          variant="outline"
          disabled
          aria-describedby={hintId}
          className="h-auto min-h-10 whitespace-normal text-left"
        >
          {NO_CLICKUP_BOARD_TEXT}
        </Button>
        <p id={hintId} className="text-xs text-muted-foreground sm:text-right">
          {isAdmin ? ADMIN_HINTS[link.reason] : "Ask an admin to set it."}
        </p>
      </div>
    );
  }

  return (
    <Button asChild variant="outline">
      <a
        href={link.url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${link.label} (opens in a new tab)`}
        data-clickup-target={link.kind}
      >
        <ExternalLink className="mr-2 h-4 w-4" aria-hidden="true" />
        {link.kind === "list" ? "Open list in ClickUp" : "Open folder in ClickUp"}
      </a>
    </Button>
  );
}
