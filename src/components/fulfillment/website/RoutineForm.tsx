import { useState } from "react";
import { z } from "zod";
import { useUserRole } from "@/hooks/useUserRole";
import {
  changedValues,
  expectedVersion,
  filledValues,
  optionalText,
  options,
  requiredText,
  splitLines,
  type Option,
} from "@/lib/fulfillment/edits";
import {
  APPLIES_TO,
  APPLIES_TO_LABELS,
  COST_UNITS,
  COST_UNIT_LABELS,
  CROSS_MODULE_LABEL,
  EXECUTION_PLATFORMS,
  EXECUTION_PLATFORM_LABELS,
  REGISTRY_MODULES,
  REGISTRY_NOTICE,
  REGISTRY_STATUSES,
  REGISTRY_STATUS_LABELS,
  TRIGGER_TYPES,
  TRIGGER_TYPE_LABELS,
  registryModuleLabel,
  type RegistryRoutine,
} from "@/lib/fulfillment/website";
import { EditDialog } from "../shared/edit/EditDialog";
import type { FieldSpec } from "../shared/edit/fields";
import { useEditScope } from "../shared/edit/scope";

const MAX_LIST = 30;
const lines = (noun: string) =>
  z
    .string()
    .refine((v) => splitLines(v).length <= MAX_LIST, `List ${MAX_LIST} ${noun} or fewer.`)
    .refine((v) => splitLines(v).every((item) => item.length <= 200), "Keep each line to 200 characters or fewer.");

const KEY_RULE = /^[a-z0-9][a-z0-9_-]{2,79}$/;
const KEY_MESSAGE = "Use 3 to 80 lower-case letters, digits, dashes or underscores, for example seo-watch-weekly.";

const routineSchema = z.object({
  scope: z.string(),
  /** Checked only for a new entry (see newRoutineSchema): an existing key is never changed. */
  routine_key: z.string().trim(),
  name: requiredText(200, "Give the routine a name."),
  purpose: optionalText(2000),
  description: optionalText(2000),
  module_key: z.string(),
  execution_platform: z.string(),
  code_location: optionalText(500),
  trigger_type: z.string(),
  schedule_text: optionalText(200),
  schedule_cron: optionalText(120),
  schedule_timezone: optionalText(64),
  applies_to: z.string(),
  data_sources: lines("data sources"),
  destination_tables: lines("destinations"),
  auth_requirements: optionalText(2000),
  estimated_monthly_cost: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d{1,9}(\.\d{1,2})?$/.test(v), "Enter a number such as 250 or 12.50, or leave it empty."),
  cost_unit: z.string(),
  estimated_cost_note: optionalText(1000),
  failure_behavior: optionalText(2000),
  dependencies: lines("dependencies"),
  uses_llm: z.boolean(),
  registry_status: z.string(),
  reported_running: z.string(),
  source_of_record: optionalText(300),
  notes: optionalText(2000),
});
type RoutineValues = z.infer<typeof routineSchema>;
const newRoutineSchema = routineSchema.refine((v) => KEY_RULE.test(v.routine_key), { message: KEY_MESSAGE, path: ["routine_key"] });

const LIST_KEYS = ["data_sources", "destination_tables", "dependencies"] as const;
/** Form fields that are not sent under their own name when an entry is edited. */
const NOT_SENT_AS_IS = ["scope", "routine_key", "module_key", "trigger_type", "estimated_monthly_cost", "reported_running"] as const;
const SHARED = "shared";
const THIS_CLIENT = "client";

/** verified_active is offered to admins only. The server refuses it from anyone else as well. */
export function statusOptions(isAdmin: boolean): Option[] {
  return options(
    REGISTRY_STATUSES.filter((s) => isAdmin || s !== "verified_active"),
    REGISTRY_STATUS_LABELS,
  );
}

function fields(isNew: boolean, hasClient: boolean, statusChoices: Option[] | null): FieldSpec<RoutineValues>[] {
  const list: FieldSpec<RoutineValues>[] = [];
  if (isNew) {
    list.push({
      name: "routine_key",
      label: "Routine key",
      kind: "text",
      max: 80,
      placeholder: "seo-watch-weekly",
      description: "A stable key. It cannot be changed later.",
    });
    if (hasClient) {
      list.push({
        name: "scope",
        label: "Registered for",
        kind: "select",
        options: [
          { value: SHARED, label: "Shared (serves several clients)" },
          { value: THIS_CLIENT, label: "This client only" },
        ],
      });
    }
  }
  list.push(
    { name: "name", label: "Name", kind: "text", max: 200, wide: true },
    { name: "purpose", label: "Purpose", kind: "textarea", max: 2000, rows: 2 },
    { name: "description", label: "Description", kind: "textarea", max: 2000, rows: 2 },
    {
      name: "module_key",
      label: "Fulfillment module",
      kind: "select",
      options: REGISTRY_MODULES.map((key) => ({ value: key, label: registryModuleLabel(key) })),
      emptyLabel: `${CROSS_MODULE_LABEL} (serves several modules)`,
    },
    { name: "execution_platform", label: "Execution platform", kind: "select", options: options(EXECUTION_PLATFORMS, EXECUTION_PLATFORM_LABELS) },
    {
      name: "code_location",
      label: "Script or function location",
      kind: "text",
      max: 500,
      wide: true,
      description: "A script path, function name or repository location.",
    },
    { name: "trigger_type", label: "Trigger", kind: "select", options: options(TRIGGER_TYPES, TRIGGER_TYPE_LABELS), emptyLabel: "Not recorded" },
    { name: "schedule_text", label: "Schedule in words", kind: "text", max: 200, placeholder: "Every day at 7:30 AM Eastern" },
    { name: "schedule_cron", label: "Schedule as a cron line", kind: "text", max: 120, placeholder: "30 7 * * *" },
    { name: "schedule_timezone", label: "Time zone", kind: "text", max: 64, placeholder: "America/New_York" },
    {
      name: "applies_to",
      label: "Applies to",
      kind: "select",
      options: options(APPLIES_TO, APPLIES_TO_LABELS),
      wide: true,
      description: "Which clients it serves. The list of clients itself cannot be changed here yet.",
    },
    { name: "data_sources", label: "Data sources", kind: "textarea", rows: 3, description: "Where it reads from, one on each line." },
    { name: "destination_tables", label: "Destination tables", kind: "textarea", rows: 3, description: "Where it writes, one on each line." },
    {
      name: "auth_requirements",
      label: "Authentication requirements",
      kind: "textarea",
      max: 2000,
      rows: 2,
      description: "The access it needs, in words. Never a password, token or key.",
    },
    { name: "estimated_monthly_cost", label: "Estimated monthly cost", kind: "text", max: 12, description: "A number. Leave empty when not estimated." },
    { name: "cost_unit", label: "Cost unit", kind: "select", options: options(COST_UNITS, COST_UNIT_LABELS) },
    { name: "estimated_cost_note", label: "Cost note", kind: "textarea", max: 1000, rows: 2 },
    {
      name: "failure_behavior",
      label: "Failure and retry behaviour",
      kind: "textarea",
      max: 2000,
      rows: 2,
      description: "What it does when something fails, and how it retries.",
    },
    { name: "dependencies", label: "Dependencies", kind: "textarea", rows: 2, description: "Routine keys or other things it depends on, one on each line." },
    { name: "uses_llm", label: "It uses an AI model", kind: "checkbox" },
  );
  if (statusChoices) {
    list.push(
      {
        name: "registry_status",
        label: "Registry status",
        kind: "select",
        options: statusChoices,
        description: "What the registry says about this routine. Choosing a status changes this record only: it does not switch the routine on or off.",
      },
      {
        name: "reported_running",
        label: "For a documented entry: does its source say it runs?",
        kind: "select",
        options: [
          { value: "yes", label: "Its source says it runs" },
          { value: "no", label: "Not known whether it runs" },
        ],
        emptyLabel: "Leave as it is",
        description: "This writes down what the source says. Nobody has checked it here.",
      },
    );
  }
  list.push(
    { name: "source_of_record", label: "Source of record", kind: "text", max: 300, wide: true, description: "Where this description came from, for example an inventory and its date." },
    { name: "notes", label: "Notes", kind: "textarea", max: 2000, rows: 2 },
  );
  return list;
}

/**
 * Writes down a routine in the registry, or corrects its entry. It is
 * documentation only: nothing here starts, stops or schedules a routine.
 */
export function RoutineForm({
  onOpenChange,
  routine,
  defaultModule,
}: {
  onOpenChange: (open: boolean) => void;
  routine?: RegistryRoutine;
  /** The module a new entry starts with, for example "website" on the Website screen. */
  defaultModule?: string;
}) {
  const { clientId } = useEditScope();
  const { isAdmin } = useUserRole();
  const [opened] = useState(routine);
  const [initial] = useState<RoutineValues>(() => ({
    scope: SHARED,
    routine_key: routine?.routineKey ?? "",
    name: routine?.name ?? "",
    purpose: routine?.purpose ?? "",
    description: routine?.description ?? "",
    module_key: routine ? (routine.moduleKey ?? "") : (defaultModule ?? ""),
    execution_platform: routine?.executionPlatform ?? "unknown",
    code_location: routine?.codeLocation ?? "",
    trigger_type: routine?.triggerType ?? "",
    schedule_text: routine?.scheduleText ?? "",
    schedule_cron: routine?.scheduleCron ?? "",
    schedule_timezone: routine?.scheduleTimezone ?? "",
    applies_to: routine?.appliesTo ?? "unknown",
    data_sources: (routine?.dataSources ?? []).join("\n"),
    destination_tables: (routine?.destinationTables ?? []).join("\n"),
    auth_requirements: routine?.authRequirements ?? "",
    estimated_monthly_cost: routine?.estimatedMonthlyCost != null ? String(routine.estimatedMonthlyCost) : "",
    cost_unit: routine?.costUnit ?? "unknown",
    estimated_cost_note: routine?.estimatedCostNote ?? "",
    failure_behavior: routine?.failureBehavior ?? "",
    dependencies: (routine?.dependencies ?? []).join("\n"),
    uses_llm: routine?.usesLlm ?? false,
    registry_status: routine?.registryStatus ?? "proposed",
    reported_running: "",
    source_of_record: routine?.sourceOfRecord ?? "",
    notes: routine?.notes ?? "",
  }));

  // Only an admin can change an entry that is verified active, so nobody else is offered its status.
  const statusLocked = !!opened && opened.registryStatus === "verified_active" && !isAdmin;
  const statusChoices = statusLocked ? null : statusOptions(!!isAdmin);

  const toInput = (values: RoutineValues) => {
    const cost = (value: string | undefined) => (value ? { estimated_monthly_cost: Number(value) } : {});
    const running = (status: string, value: string) =>
      !statusLocked && status === "documented" && value !== "" ? { reported_running: value === "yes" } : {};

    if (!opened) {
      const { scope, estimated_monthly_cost, reported_running, uses_llm, data_sources, destination_tables, dependencies, ...rest } = values;
      const listed = { data_sources, destination_tables, dependencies };
      const lists: Record<string, string[]> = {};
      for (const key of LIST_KEYS) {
        const items = splitLines(listed[key]);
        if (items.length > 0) lists[key] = items;
      }
      return {
        // A shared entry carries no client. Sent explicitly so the form's own client is not attached to it.
        client_id: scope === THIS_CLIENT ? clientId : undefined,
        ...filledValues(rest),
        ...lists,
        ...cost(estimated_monthly_cost.trim()),
        ...(uses_llm ? { uses_llm: true } : {}),
        ...running(values.registry_status, reported_running),
      };
    }

    const changes = changedValues(initial, values);
    const { module_key, trigger_type, estimated_monthly_cost } = changes;
    const input: Record<string, unknown> = { ...changes };
    for (const key of NOT_SENT_AS_IS) delete input[key];
    for (const key of LIST_KEYS) {
      if (changes[key] === undefined) continue;
      const before = splitLines(initial[key]);
      const after = splitLines(values[key]);
      if (before.join("\n") === after.join("\n")) delete input[key];
      else input[key] = after;
    }
    if (module_key !== undefined) Object.assign(input, module_key === "" ? { cross_module: true } : { module_key });
    if (trigger_type) input.trigger_type = trigger_type;
    Object.assign(input, cost(estimated_monthly_cost?.trim()), running(values.registry_status, values.reported_running));
    if (statusLocked) delete input.registry_status;
    if (Object.keys(input).length === 0) return null;
    return {
      client_id: opened.clientId ?? undefined,
      routine_key: opened.routineKey,
      ...input,
      ...expectedVersion(opened.updatedAt),
    };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={opened ? "Edit registry entry" : "Add registry entry"}
      description={
        opened
          ? `Registry entry "${opened.routineKey}". ${REGISTRY_NOTICE}`
          : `${REGISTRY_NOTICE} A new entry is a description of a routine that exists, or is proposed, somewhere else.`
      }
      operation="save_routine"
      schema={opened ? routineSchema : newRoutineSchema}
      defaultValues={initial}
      fields={fields(!opened, !!clientId, statusChoices)}
      toInput={toInput}
      caution={
        statusLocked
          ? "This entry is verified active. Only an admin can change its status, so the status is not offered here. Never put a password, token or key in any field."
          : "Describe access in words. Never put a password, token or key in any field."
      }
      saved="Registry entry saved. Nothing was started, stopped or scheduled."
      submitLabel={opened ? "Save changes" : "Add entry"}
    />
  );
}
