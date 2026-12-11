/**
 * Builds the link from a Fulfillment module into the matching place in ClickUp.
 * A link is built from numeric ids only. Nothing else is ever put into the URL.
 */

const CLICKUP_APP = "https://app.clickup.com";
const DIGITS_ONLY = /^[0-9]{1,32}$/;

/** A ClickUp id as stored: digits only, no spaces, no signs. */
export function isClickUpId(value: unknown): value is string {
  return typeof value === "string" && DIGITS_ONLY.test(value);
}

/** The list view of one ClickUp list, or null when either id is not digits only. */
export function clickUpListUrl(workspaceId: unknown, listId: unknown): string | null {
  return isClickUpId(workspaceId) && isClickUpId(listId) ? `${CLICKUP_APP}/${workspaceId}/v/l/li/${listId}` : null;
}

/** The view of one ClickUp folder, or null when either id is not digits only. */
export function clickUpFolderUrl(workspaceId: unknown, folderId: unknown): string | null {
  return isClickUpId(workspaceId) && isClickUpId(folderId) ? `${CLICKUP_APP}/${workspaceId}/v/f/${folderId}` : null;
}

export interface ClickUpMappingIds {
  workspace_id: string | null;
  folder_id: string | null;
  mapping_state: string;
}

export interface ClickUpListIds {
  list_id: string | null;
}

export type ClickUpModuleLink =
  | { kind: "list"; url: string; label: string }
  | { kind: "folder"; url: string; label: string }
  | { kind: "none"; reason: "missing" | "unverified" };

interface ResolveInput {
  mapping: ClickUpMappingIds | null | undefined;
  /** This client's list for this module, when one is set. */
  list: ClickUpListIds | null | undefined;
  clientName: string | null | undefined;
  moduleLabel: string;
}

/**
 * Where "Open in ClickUp" goes for one client and one module.
 * First the module's own list, then the client's folder, otherwise no link.
 * Only a verified mapping is used: an unverified or invalid one never gives a link.
 */
export function resolveClickUpModuleLink({ mapping, list, clientName, moduleLabel }: ResolveInput): ClickUpModuleLink {
  if (!mapping) return { kind: "none", reason: "missing" };
  if (mapping.mapping_state !== "verified") return { kind: "none", reason: "unverified" };

  const client = clientName?.trim() || "this client";

  const listUrl = clickUpListUrl(mapping.workspace_id, list?.list_id);
  if (listUrl) return { kind: "list", url: listUrl, label: `Open ${client} ${moduleLabel} list in ClickUp` };

  const folderUrl = clickUpFolderUrl(mapping.workspace_id, mapping.folder_id);
  if (folderUrl) return { kind: "folder", url: folderUrl, label: `Open ${client} folder in ClickUp` };

  return { kind: "none", reason: "missing" };
}
