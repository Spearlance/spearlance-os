import { ExternalLink, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { boardLinkStatus, type MappingLike } from "@/lib/fulfillment/modules";

interface OpenClickUpBoardProps {
  mapping: MappingLike | null | undefined;
  isAdmin: boolean;
}

const MESSAGES = {
  missing: "No ClickUp board is set for this client yet.",
  unverified: "A ClickUp board is entered for this client but has not been verified.",
  invalid: "The ClickUp board link for this client is marked invalid.",
} as const;

/**
 * Opens the client's ClickUp board. A link is only rendered for a verified
 * mapping with a well-formed app.clickup.com URL; every other case shows why
 * there is no link and who can fix it.
 */
export function OpenClickUpBoard({ mapping, isAdmin }: OpenClickUpBoardProps) {
  const status = boardLinkStatus(mapping);

  if (status === "ready" && mapping?.board_url) {
    return (
      <Button asChild variant="outline">
        <a href={mapping.board_url} target="_blank" rel="noopener noreferrer">
          <ExternalLink className="mr-2 h-4 w-4" />
          Open ClickUp board
        </a>
      </Button>
    );
  }

  return (
    <div className="flex items-start gap-2 text-sm text-muted-foreground" role="status">
      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
      <span>
        {MESSAGES[status as keyof typeof MESSAGES]}{" "}
        {isAdmin
          ? "Set it in Admin, under this client's Fulfillment section."
          : "Ask an admin to set it."}
      </span>
    </div>
  );
}
