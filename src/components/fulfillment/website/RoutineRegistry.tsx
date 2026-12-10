import { useState, type ReactNode } from "react";
import {
  Archive,
  BadgeCheck,
  CircleHelp,
  FileText,
  Hand,
  Info,
  Lightbulb,
  PauseCircle,
  Pencil,
  Plus,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRoutineHistory } from "@/hooks/useWebsiteManagement";
import { NOT_RECORDED } from "@/lib/fulfillment/records";
import {
  CROSS_MODULE,
  CROSS_MODULE_LABEL,
  EXECUTION_PLATFORMS,
  REGISTRY_MODULES,
  REGISTRY_NOTICE,
  REGISTRY_STATUSES,
  REGISTRY_STATUS_LABELS,
  REGISTRY_STATUS_MEANINGS,
  UNCLASSIFIED,
  UNCLASSIFIED_LABEL,
  appliesToLabel,
  collectionOkLabel,
  costAmount,
  executionPlatformLabel,
  lastRunStatus,
  monthlyCostLabel,
  registryModuleLabel,
  registryStatusKey,
  registryStatusLabel,
  reportedRunningLabel,
  routineTriggerLabel,
  runStatusLabel,
  scheduleLabel,
  triggerTypeLabel,
  type RegistryRoutine,
  type RoutineRun,
} from "@/lib/fulfillment/website";
import { formatDateTime } from "@/lib/fulfillment/work";
import { TonePill, type Tone } from "../shared/badges";
import { DetailPanel, ExternalAddress, Field, Fields, None, Section } from "../shared/DetailPanel";
import { useEditScope } from "../shared/edit/scope";
import { RecordTable, type Column } from "../shared/RecordTable";
import { InlineError } from "../work/badges";
import { RoutineForm } from "./RoutineForm";

const muted = (text: string) => <span className="text-muted-foreground">{text}</span>;

/**
 * Each status has its own words and its own icon. Only "Verified active" is
 * green: it is the one status where an admin has confirmed the routine runs.
 */
const STATUS_STYLES: Record<string, { tone: Tone; icon: LucideIcon; className?: string }> = {
  documented: { tone: "neutral", icon: FileText },
  verified_active: { tone: "green", icon: BadgeCheck },
  proposed: { tone: "dashed", icon: Lightbulb, className: "italic" },
  paused: { tone: "amber", icon: PauseCircle },
  held: { tone: "amber", icon: Hand, className: "border-dashed" },
  retired: { tone: "neutral", icon: Archive, className: "line-through decoration-muted-foreground/60" },
  [UNCLASSIFIED]: { tone: "dashed", icon: CircleHelp },
};

export function RegistryStatusBadge({ routine }: { routine: Pick<RegistryRoutine, "registryStatus" | "state"> }) {
  const key = registryStatusKey(routine);
  const style = STATUS_STYLES[key];
  return (
    <span data-registry-status={key} title={routine.registryStatus ? REGISTRY_STATUS_MEANINGS[routine.registryStatus] : undefined}>
      <TonePill tone={style.tone} icon={style.icon} className={style.className}>
        {registryStatusLabel(routine)}
      </TonePill>
    </span>
  );
}

const RUN_TONES: Record<string, Tone> = {
  succeeded: "green",
  ok: "green",
  partial: "amber",
  failed: "red",
  skipped: "neutral",
  unknown: "dashed",
};
const RunPill = ({ status }: { status: string }) => <TonePill tone={RUN_TONES[status] ?? "dashed"}>{runStatusLabel(status)}</TonePill>;

function columns(clientName: string | undefined, showScope: boolean): Column<RegistryRoutine>[] {
  const scope = (r: RegistryRoutine) => (r.clientId ? (clientName ?? "This client") : "Shared");
  return [
    {
      key: "name",
      label: "Routine",
      className: "min-w-[12rem] max-w-[18rem]",
      cell: (r) => r.name,
      sort: (r) => r.name,
    },
    {
      key: "purpose",
      label: "Purpose",
      className: "min-w-[12rem] max-w-[18rem]",
      cell: (r) => {
        const purpose = r.purpose ?? r.description;
        return purpose ? (
          <span className="line-clamp-2 text-muted-foreground" title={purpose}>
            {purpose}
          </span>
        ) : (
          muted(NOT_RECORDED)
        );
      },
      csv: (r) => r.purpose ?? r.description ?? "",
    },
    { key: "module", label: "Module", cell: (r) => registryModuleLabel(r.moduleKey), sort: (r) => registryModuleLabel(r.moduleKey) },
    ...(showScope ? [{ key: "scope", label: "Registered for", cell: scope, sort: scope } satisfies Column<RegistryRoutine>] : []),
    {
      key: "platform",
      label: "Platform",
      cell: (r) => executionPlatformLabel(r.executionPlatform),
      sort: (r) => executionPlatformLabel(r.executionPlatform),
    },
    {
      key: "schedule",
      label: "Schedule",
      className: "min-w-[9rem]",
      cell: (r) => scheduleLabel(r) ?? muted(NOT_RECORDED),
      sort: (r) => scheduleLabel(r),
    },
    {
      key: "status",
      label: "Status",
      cell: (r) => <RegistryStatusBadge routine={r} />,
      sort: (r) => registryStatusLabel(r),
    },
    {
      key: "run",
      label: "Last run",
      className: "min-w-[9rem]",
      cell: (r) =>
        r.lastRunAt ? (
          <>
            <RunPill status={lastRunStatus(r)} />
            <span className="mt-0.5 block text-xs text-muted-foreground">{formatDateTime(r.lastRunAt)}</span>
          </>
        ) : (
          muted("No run reported")
        ),
      sort: (r) => r.lastRunAt,
      csv: (r) => (r.lastRunAt ? `${runStatusLabel(lastRunStatus(r))} ${r.lastRunAt}` : ""),
    },
    {
      key: "success",
      label: "Last successful run",
      cell: (r) => (r.lastSuccessfulRunAt ? formatDateTime(r.lastSuccessfulRunAt) : muted("None reported")),
      sort: (r) => r.lastSuccessfulRunAt,
    },
    {
      key: "cost",
      label: "Estimated monthly cost",
      cell: (r) => (r.estimatedMonthlyCost === null && r.costUnit !== "none" ? muted(monthlyCostLabel(r)) : monthlyCostLabel(r)),
      sort: (r) => r.estimatedMonthlyCost,
      csv: (r) => monthlyCostLabel(r),
    },
  ];
}

function TextList({ items, empty }: { items: string[]; empty: string }) {
  if (items.length === 0) return <>{empty}</>;
  return (
    <ul className="list-disc space-y-0.5 pl-4">
      {items.map((item) => (
        <li key={item} className="break-words">
          {item}
        </li>
      ))}
    </ul>
  );
}

function Run({ run }: { run: RoutineRun }) {
  const cost = costAmount(run.cost, run.costUnit);
  return (
    <li className="space-y-1 rounded-md border p-2 text-sm" data-testid="routine-run">
      <div className="flex flex-wrap items-center gap-1.5">
        <RunPill status={run.status} />
        <span className="text-xs text-muted-foreground">
          {run.startedAt ? `${formatDateTime(run.startedAt)} to ` : "Finished "}
          {formatDateTime(run.finishedAt)}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        The routine itself: {collectionOkLabel(run.collectionOk).toLowerCase()}. Items processed:{" "}
        {run.itemsProcessed ?? "not reported"}. Items failed: {run.itemsFailed ?? "not reported"}.
        {run.itemsSkipped !== null ? ` Items out of scope (not failures): ${run.itemsSkipped}.` : ""} Cost: {cost ?? "not reported"}.
        {run.revision !== null && run.revision > 1 ? " The run reported more than once; this is its latest report." : ""}
      </p>
      {run.summary && <p className="break-words">{run.summary}</p>}
      {run.evidenceUrl && (
        <p className="text-xs">
          <ExternalAddress url={run.evidenceUrl} label="Evidence" />
        </p>
      )}
    </li>
  );
}

function RunHistory({ routine, limited }: { routine: RegistryRoutine; limited: boolean }) {
  const { clientId } = useEditScope();
  const { data, isLoading, isError } = useRoutineHistory(clientId, routine, !limited);
  const verifiedBy = data?.routine?.statusVerifiedBy ?? routine.statusVerifiedBy;
  return (
    <>
      {verifiedBy && (
        <Section title="Who verified the status">
          <None>Recorded as person id {verifiedBy.slice(0, 8)}. Their name is not returned with the registry.</None>
        </Section>
      )}
      <Section title={data ? `Run history (${data.runs.length})` : "Run history"}>
        {limited && <None>Run history is not available from the older register.</None>}
        {isLoading && !limited && <None>Loading the run history.</None>}
        {isError && <InlineError message="The run history could not be loaded." />}
        {data && (
          <>
            {data.totals && (
              <Fields>
                <Field label="Runs, last 30 days">{data.totals.runs}</Field>
                <Field label="Succeeded">{data.totals.succeeded}</Field>
                <Field label="Partly succeeded">{data.totals.partial}</Field>
                <Field label="Failed">{data.totals.failed}</Field>
                <Field label="Cost, last 30 days">{costAmount(data.totals.cost, data.totals.costUnit) ?? "Not reported"}</Field>
              </Fields>
            )}
            {data.runs.length === 0 ? (
              <None>No run has been reported for this routine.</None>
            ) : (
              <ol className="space-y-2" aria-label="Reported runs, newest first">
                {data.runs.map((run) => (
                  <Run key={run.id} run={run} />
                ))}
              </ol>
            )}
          </>
        )}
      </Section>
    </>
  );
}

function RoutineDetail({
  routine,
  limited,
  clientName,
  onClose,
  onEdit,
}: {
  routine: RegistryRoutine;
  limited: boolean;
  clientName: string | undefined;
  onClose: () => void;
  onEdit: (() => void) | null;
}) {
  const schedule = scheduleLabel(routine);
  const running = reportedRunningLabel(routine);
  const clients: ReactNode = routine.clientId
    ? `Registered for ${clientName ?? "this client"} only.`
    : routine.appliesTo === "listed_clients"
      ? "The list of clients is not returned with the registry yet."
      : routine.appliesTo === "all_clients"
        ? "Every client."
        : "No client list is recorded.";
  return (
    <DetailPanel
      eyebrow="Selected routine"
      title={routine.name}
      onClose={onClose}
      badges={
        <>
          <RegistryStatusBadge routine={routine} />
          <span className="text-xs text-muted-foreground">{routine.routineKey}</span>
        </>
      }
    >
      <p className="text-xs text-muted-foreground">{REGISTRY_NOTICE}</p>
      {onEdit && (
        <Button size="sm" variant="outline" onClick={onEdit}>
          <Pencil className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          Edit registry entry
        </Button>
      )}

      <Section title="Name and purpose">
        <Fields>
          <Field label="Purpose" wide>
            {routine.purpose ?? NOT_RECORDED}
          </Field>
          {routine.description && routine.description !== routine.purpose && (
            <Field label="Description" wide>
              {routine.description}
            </Field>
          )}
          <Field label="Fulfillment module">{registryModuleLabel(routine.moduleKey)}</Field>
          <Field label="Uses an AI model">{routine.usesLlm === null ? NOT_RECORDED : routine.usesLlm ? "Yes" : "No"}</Field>
        </Fields>
      </Section>

      <Section title="Where and when it runs">
        <Fields>
          <Field label="Execution platform">{executionPlatformLabel(routine.executionPlatform)}</Field>
          <Field label="Trigger">
            {triggerTypeLabel(routine.triggerType)}
            {routine.triggerOwner && routine.triggerOwner !== "unknown" && (
              <span className="block text-xs text-muted-foreground">Started by: {routineTriggerLabel(routine.triggerOwner)}</span>
            )}
          </Field>
          <Field label="Script or function location" wide>
            {routine.codeLocation ? <code className="break-all text-xs">{routine.codeLocation}</code> : NOT_RECORDED}
          </Field>
          <Field label="Schedule" wide>
            {schedule ?? NOT_RECORDED}
            {routine.scheduleCron && (
              <span className="block text-xs text-muted-foreground">
                Cron line: <code>{routine.scheduleCron}</code>
                {routine.scheduleTimezone ? `, time zone ${routine.scheduleTimezone}` : ", time zone not recorded"}
              </span>
            )}
          </Field>
        </Fields>
      </Section>

      <Section title="Clients and data">
        <Fields>
          <Field label="Applies to">{appliesToLabel(routine.appliesTo)}</Field>
          <Field label="Clients">{clients}</Field>
          <Field label="Data sources" wide>
            <TextList items={routine.dataSources} empty={NOT_RECORDED} />
          </Field>
          <Field label="Destination tables" wide>
            <TextList items={routine.destinationTables} empty={NOT_RECORDED} />
          </Field>
        </Fields>
      </Section>

      <Section title="Access, cost and failure">
        <Fields>
          <Field label="Authentication requirements" wide>
            {routine.authRequirements ?? NOT_RECORDED}
          </Field>
          <Field label="Estimated monthly cost">{monthlyCostLabel(routine)}</Field>
          <Field label="Cost note">{routine.estimatedCostNote ?? "None"}</Field>
          <Field label="Failure and retry behaviour" wide>
            {routine.failureBehavior ?? NOT_RECORDED}
          </Field>
          <Field label="Dependencies" wide>
            <TextList items={routine.dependencies} empty="None recorded" />
          </Field>
        </Fields>
      </Section>

      <Section title="Activation status">
        <Fields>
          <Field label="Registry status" wide>
            {registryStatusLabel(routine)}
            <span className="block text-xs text-muted-foreground">
              {routine.registryStatus
                ? REGISTRY_STATUS_MEANINGS[routine.registryStatus]
                : "This entry comes from the older register and has no registry status. It is not verified."}
              {running ? ` ${running}` : ""}
            </span>
          </Field>
          <Field label="Status verified">
            {routine.statusVerifiedAt ? formatDateTime(routine.statusVerifiedAt) : "Never"}
          </Field>
          <Field label="Source of record">{routine.sourceOfRecord ?? NOT_RECORDED}</Field>
          <Field label="Last run">
            {routine.lastRunAt ? `${runStatusLabel(lastRunStatus(routine))}, ${formatDateTime(routine.lastRunAt)}` : "No run reported"}
          </Field>
          <Field label="Last successful run">
            {routine.lastSuccessfulRunAt ? formatDateTime(routine.lastSuccessfulRunAt) : "None reported"}
          </Field>
          {routine.lastRunNote && (
            <Field label="Note from the last run" wide>
              {routine.lastRunNote}
            </Field>
          )}
          <Field label="Notes" wide>
            {routine.notes ?? "None"}
          </Field>
          <Field label="Entry last changed">{formatDateTime(routine.updatedAt)}</Field>
        </Fields>
      </Section>

      <RunHistory routine={routine} limited={limited} />
    </DetailPanel>
  );
}

export const LIMITED_REGISTRY_NOTICE =
  "The registry could not be loaded from the Fulfillment API, so this is the older register. Purpose, platform, cost and run history may be missing, and entries cannot be added or edited from here.";

interface Props {
  routines: RegistryRoutine[];
  /** True when the rows come from the older register instead of the Fulfillment API. */
  limited?: boolean;
  /** The selected client's name, for entries registered for that client only. */
  clientName?: string;
  /** Adds a column saying whether an entry is shared or belongs to the client. */
  showScope?: boolean;
  /** The module a new entry starts with. */
  defaultModule?: string;
  emptyText?: string;
}

type Editing = { routine?: RegistryRoutine } | null;

/**
 * The automation registry as a table: what each routine is, where it runs,
 * its status in the registry and its reported runs. It is an inventory.
 * Nothing on it starts, stops, schedules or approves a routine.
 */
export function RoutineRegistry({
  routines,
  limited = false,
  clientName,
  showScope = false,
  defaultModule,
  emptyText = "No routines are registered here.",
}: Props) {
  const { canEdit } = useEditScope();
  const [editing, setEditing] = useState<Editing>(null);
  const mayEdit = canEdit && !limited;
  const statusValues = [...REGISTRY_STATUSES, ...(routines.some((r) => !r.registryStatus) ? [UNCLASSIFIED] : [])];

  return (
    <div className="space-y-3">
      <p className="flex items-start gap-2 rounded-md border bg-card p-3 text-sm">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span>{REGISTRY_NOTICE}</span>
      </p>
      {limited && (
        <p role="status" className="flex items-start gap-2 rounded-md border border-dashed bg-card p-3 text-sm text-muted-foreground">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{LIMITED_REGISTRY_NOTICE}</span>
        </p>
      )}
      <RecordTable
        name="Routines"
        rows={routines}
        getId={(r) => r.id}
        columns={columns(clientName, showScope)}
        searchText={(r) => `${r.name} ${r.routineKey} ${r.purpose ?? ""} ${r.description ?? ""} ${r.notes ?? ""}`}
        initialSort={{ key: "name", direction: "asc" }}
        filters={[
          {
            key: "status",
            label: "Filter by status",
            allLabel: "All statuses",
            value: (r) => registryStatusKey(r),
            options: statusValues.map((value) => ({
              value,
              label: value === UNCLASSIFIED ? UNCLASSIFIED_LABEL : REGISTRY_STATUS_LABELS[value as keyof typeof REGISTRY_STATUS_LABELS],
            })),
          },
          {
            key: "platform",
            label: "Filter by platform",
            allLabel: "All platforms",
            value: (r) => r.executionPlatform ?? "unknown",
            options: EXECUTION_PLATFORMS.map((value) => ({ value, label: executionPlatformLabel(value) })),
          },
          {
            key: "module",
            label: "Filter by module",
            allLabel: "All modules",
            value: (r) => r.moduleKey ?? CROSS_MODULE,
            options: [
              ...REGISTRY_MODULES.map((value) => ({ value: value as string, label: registryModuleLabel(value) })),
              { value: CROSS_MODULE, label: CROSS_MODULE_LABEL },
            ],
          },
        ]}
        exportable
        emptyText={emptyText}
        detailLabel="Routine details"
        detail={(routine, onClose) => (
          <RoutineDetail
            routine={routine}
            limited={limited}
            clientName={clientName}
            onClose={onClose}
            onEdit={mayEdit ? () => setEditing({ routine }) : null}
          />
        )}
        toolbar={
          mayEdit ? (
            <Button size="sm" variant="outline" className="h-9" onClick={() => setEditing({})}>
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Add registry entry
            </Button>
          ) : undefined
        }
      />
      {editing && (
        <RoutineForm routine={editing.routine} defaultModule={defaultModule} onOpenChange={(open) => !open && setEditing(null)} />
      )}
    </div>
  );
}
