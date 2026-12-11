import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Layers } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fulfillmentQueryKey, useFulfillmentModules } from "@/hooks/useFulfillmentModules";
import {
  MODULE_STATES,
  STATE_LABELS,
  isClickUpBoardUrl,
  type FulfillmentModuleKey,
  type FulfillmentModuleState,
} from "@/lib/fulfillment/modules";

interface FulfillmentModulesSectionProps {
  clientId: string;
}

interface ModuleDraft {
  state: FulfillmentModuleState;
  effective_from: string;
  effective_to: string;
}

const MAPPING_FIELDS = [
  { name: "workspace_id", label: "Workspace ID" },
  { name: "space_id", label: "Space ID" },
  { name: "folder_id", label: "Folder ID" },
  { name: "primary_list_id", label: "Primary list ID" },
  { name: "board_view_id", label: "Board view ID" },
] as const;

type MappingFieldName = (typeof MAPPING_FIELDS)[number]["name"] | "board_url";
type MappingDraft = Record<MappingFieldName, string>;

const EMPTY_MAPPING: MappingDraft = {
  workspace_id: "",
  space_id: "",
  folder_id: "",
  primary_list_id: "",
  board_view_id: "",
  board_url: "",
};

const MAPPING_STATE_LABELS: Record<string, string> = {
  unverified: "Not verified",
  verified: "Verified",
  invalid: "Marked invalid",
};

// This section sits inside the client edit form; Enter in one of its inputs
// must not submit that form.
const blockEnter = (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key === "Enter") e.preventDefault();
};

/**
 * Admin-only editor for a client's Fulfillment modules and ClickUp mapping.
 * The database refuses these writes for anyone who is not an admin; this
 * component is only mounted on the admin page.
 */
export function FulfillmentModulesSection({ clientId }: FulfillmentModulesSectionProps) {
  const queryClient = useQueryClient();
  const { modules, mapping, isLoading, isError } = useFulfillmentModules(clientId);
  const [drafts, setDrafts] = useState<Partial<Record<FulfillmentModuleKey, ModuleDraft>>>({});
  const [mappingDraft, setMappingDraft] = useState<MappingDraft>(EMPTY_MAPPING);
  const [savingModules, setSavingModules] = useState(false);
  const [savingMapping, setSavingMapping] = useState(false);

  useEffect(() => {
    const next: Partial<Record<FulfillmentModuleKey, ModuleDraft>> = {};
    modules.forEach((m) => {
      next[m.key] = {
        state: m.state,
        effective_from: m.entitlement?.effective_from ?? "",
        effective_to: m.entitlement?.effective_to ?? "",
      };
    });
    setDrafts(next);
    // Reset only when the loaded data changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(modules.map((m) => [m.key, m.state, m.entitlement?.effective_from, m.entitlement?.effective_to]))]);

  useEffect(() => {
    setMappingDraft({
      workspace_id: mapping?.workspace_id ?? "",
      space_id: mapping?.space_id ?? "",
      folder_id: mapping?.folder_id ?? "",
      primary_list_id: mapping?.primary_list_id ?? "",
      board_view_id: mapping?.board_view_id ?? "",
      board_url: mapping?.board_url ?? "",
    });
  }, [mapping]);

  const changedModules = useMemo(
    () =>
      modules.filter((m) => {
        const d = drafts[m.key];
        if (!d) return false;
        return (
          d.state !== m.state ||
          d.effective_from !== (m.entitlement?.effective_from ?? "") ||
          d.effective_to !== (m.entitlement?.effective_to ?? "")
        );
      }),
    [modules, drafts],
  );

  const mappingChanged = (Object.keys(EMPTY_MAPPING) as MappingFieldName[]).some(
    (k) => mappingDraft[k].trim() !== (mapping?.[k] ?? ""),
  );
  const boardUrl = mappingDraft.board_url.trim();
  const boardUrlValid = boardUrl === "" || isClickUpBoardUrl(boardUrl);

  const refresh = () => queryClient.invalidateQueries({ queryKey: fulfillmentQueryKey(clientId) });

  const updateDraft = (key: FulfillmentModuleKey, patch: Partial<ModuleDraft>) =>
    setDrafts((prev) => ({ ...prev, [key]: { ...(prev[key] as ModuleDraft), ...patch } }));

  const saveModules = async () => {
    for (const m of changedModules) {
      const d = drafts[m.key] as ModuleDraft;
      if (d.effective_from && d.effective_to && d.effective_to < d.effective_from) {
        toast.error("Check the dates", { description: `${m.label}: the end date is before the start date.` });
        return;
      }
    }
    setSavingModules(true);
    try {
      const rows = changedModules.map((m) => {
        const d = drafts[m.key] as ModuleDraft;
        return {
          client_id: clientId,
          module_key: m.key,
          state: d.state,
          effective_from: d.effective_from || null,
          effective_to: d.effective_to || null,
        };
      });
      const { error } = await supabase
        .from("client_fulfillment_modules")
        .upsert(rows, { onConflict: "client_id,module_key" });
      if (error) throw error;
      toast.success("Fulfillment modules saved");
      await refresh();
    } catch (error) {
      toast.error("Modules were not saved", {
        description: error instanceof Error ? error.message : "The change was refused.",
      });
    } finally {
      setSavingModules(false);
    }
  };

  const saveMapping = async () => {
    if (!boardUrlValid) return;
    setSavingMapping(true);
    try {
      const values = Object.fromEntries(
        (Object.keys(EMPTY_MAPPING) as MappingFieldName[]).map((k) => [k, mappingDraft[k].trim() || null]),
      ) as Record<MappingFieldName, string | null>;
      const { error } = await supabase
        .from("client_clickup_mappings")
        .upsert({ client_id: clientId, ...values }, { onConflict: "client_id" });
      if (error) throw error;
      toast.success("ClickUp mapping saved", { description: "Verify it before the board link appears." });
      await refresh();
    } catch (error) {
      toast.error("Mapping was not saved", {
        description: error instanceof Error ? error.message : "The change was refused.",
      });
    } finally {
      setSavingMapping(false);
    }
  };

  const setMappingState = async (state: "verified" | "invalid" | "unverified") => {
    setSavingMapping(true);
    try {
      const { error } = await supabase
        .from("client_clickup_mappings")
        .update({ mapping_state: state })
        .eq("client_id", clientId);
      if (error) throw error;
      toast.success(`Mapping ${MAPPING_STATE_LABELS[state].toLowerCase()}`);
      await refresh();
    } catch (error) {
      toast.error("Mapping state was not changed", {
        description: error instanceof Error ? error.message : "The change was refused.",
      });
    } finally {
      setSavingMapping(false);
    }
  };

  return (
    <div className="space-y-4 p-3 border rounded-md" data-testid="fulfillment-modules-section">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Layers className="h-4 w-4" />
        Fulfillment
      </div>

      {isLoading && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading modules
        </div>
      )}
      {isError && <p className="text-sm text-destructive">Fulfillment settings could not be loaded.</p>}

      {!isLoading && !isError && (
        <>
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              Only an Active module, inside its dates, is shown to staff and allowed to run. Changing a module never
              deletes its history.
            </p>
            {modules.map((m) => {
              const d = drafts[m.key];
              if (!d) return null;
              return (
                <div key={m.key} className="grid grid-cols-1 sm:grid-cols-[1fr_150px_140px_140px] gap-2 items-center">
                  <div className="text-sm">
                    {m.label}
                    {!m.isAvailable && (
                      <Badge variant="outline" className="ml-2">
                        Not offered yet
                      </Badge>
                    )}
                  </div>
                  <Select
                    value={d.state}
                    onValueChange={(v) => updateDraft(m.key, { state: v as FulfillmentModuleState })}
                  >
                    <SelectTrigger aria-label={`${m.label} state`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MODULE_STATES.map((s) => (
                        <SelectItem key={s} value={s} disabled={s === "active" && !m.isAvailable}>
                          {STATE_LABELS[s]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    type="date"
                    aria-label={`${m.label} start date`}
                    value={d.effective_from}
                    onChange={(e) => updateDraft(m.key, { effective_from: e.target.value })}
                    onKeyDown={blockEnter}
                  />
                  <Input
                    type="date"
                    aria-label={`${m.label} end date`}
                    value={d.effective_to}
                    onChange={(e) => updateDraft(m.key, { effective_to: e.target.value })}
                    onKeyDown={blockEnter}
                  />
                </div>
              );
            })}
            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                onClick={saveModules}
                disabled={savingModules || changedModules.length === 0}
              >
                {savingModules && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save modules
              </Button>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t">
            <div className="flex items-center gap-2 text-sm font-medium">
              ClickUp mapping
              <Badge variant={mapping?.mapping_state === "verified" ? "secondary" : "outline"}>
                {mapping ? MAPPING_STATE_LABELS[mapping.mapping_state] ?? mapping.mapping_state : "Not set"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Enter the IDs from ClickUp. The board link only appears for staff once the mapping is verified, and any
              later change returns it to not verified.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {MAPPING_FIELDS.map((f) => (
                <div key={f.name} className="space-y-1">
                  <Label htmlFor={`clickup-${f.name}`} className="text-xs">
                    {f.label}
                  </Label>
                  <Input
                    id={`clickup-${f.name}`}
                    value={mappingDraft[f.name]}
                    onChange={(e) => setMappingDraft((prev) => ({ ...prev, [f.name]: e.target.value }))}
                    onKeyDown={blockEnter}
                  />
                </div>
              ))}
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="clickup-board_url" className="text-xs">
                  Board URL
                </Label>
                <Input
                  id="clickup-board_url"
                  placeholder="https://app.clickup.com/..."
                  value={mappingDraft.board_url}
                  aria-invalid={!boardUrlValid}
                  onChange={(e) => setMappingDraft((prev) => ({ ...prev, board_url: e.target.value }))}
                  onKeyDown={blockEnter}
                />
                {!boardUrlValid && (
                  <p className="text-xs text-destructive">The board URL must start with https://app.clickup.com/</p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {mapping && !mappingChanged && mapping.mapping_state !== "verified" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setMappingState("verified")}
                  disabled={savingMapping || !isClickUpBoardUrl(mapping.board_url)}
                >
                  Mark verified
                </Button>
              )}
              {mapping && !mappingChanged && mapping.mapping_state !== "invalid" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setMappingState("invalid")}
                  disabled={savingMapping}
                >
                  Mark invalid
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                onClick={saveMapping}
                disabled={savingMapping || !mappingChanged || !boardUrlValid}
              >
                {savingMapping && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save mapping
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
