import { Info } from "lucide-react";
import { NOT_RECORDED } from "@/lib/fulfillment/records";
import {
  ROUTINES_NOTICE,
  ROUTINE_STATES,
  ROUTINE_STATE_LABELS,
  routineRunLabel,
  routineStateLabel,
  routineTriggerLabel,
  type RoutineRow,
} from "@/lib/fulfillment/website";
import { formatDateTime } from "@/lib/fulfillment/work";
import { TonePill, type Tone } from "../shared/badges";
import { RecordTable, type Column } from "../shared/RecordTable";
import { optionsFrom } from "@/lib/fulfillment/records";

const muted = (text: string) => <span className="text-muted-foreground">{text}</span>;

const STATE_TONES: Record<string, Tone> = {
  active: "green",
  paused: "neutral",
  held: "amber",
  proposed: "dashed",
  retired: "neutral",
  unknown: "dashed",
};
const RUN_TONES: Record<string, Tone> = { ok: "green", failed: "red", unknown: "dashed" };

const COLUMNS: Column<RoutineRow>[] = [
  {
    key: "name",
    label: "Routine",
    className: "min-w-[14rem] max-w-[22rem]",
    cell: (r) => (
      <>
        {r.name}
        {r.description && <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{r.description}</span>}
      </>
    ),
    sort: (r) => r.name,
    csv: (r) => r.name,
  },
  { key: "trigger", label: "Started by", cell: (r) => routineTriggerLabel(r.routine_trigger_owner), sort: (r) => routineTriggerLabel(r.routine_trigger_owner) },
  { key: "schedule", label: "Schedule", cell: (r) => r.routine_schedule || muted(NOT_RECORDED), sort: (r) => r.routine_schedule },
  {
    key: "state",
    label: "State",
    cell: (r) => (
      <TonePill tone={STATE_TONES[r.state] ?? "neutral"} className={r.state === "proposed" ? "border-dotted italic" : undefined}>
        {routineStateLabel(r.state)}
      </TonePill>
    ),
    sort: (r) => (ROUTINE_STATES as readonly string[]).indexOf(r.state),
    csv: (r) => routineStateLabel(r.state),
  },
  {
    key: "run",
    label: "Last run",
    cell: (r) => <TonePill tone={RUN_TONES[r.routine_run_status] ?? "dashed"}>{routineRunLabel(r.routine_run_status)}</TonePill>,
    sort: (r) => routineRunLabel(r.routine_run_status),
  },
  {
    key: "ran",
    label: "Last run time",
    cell: (r) => (r.routine_last_run_at ? formatDateTime(r.routine_last_run_at) : muted("No run reported")),
    sort: (r) => r.routine_last_run_at,
  },
  {
    key: "notes",
    label: "Notes",
    className: "min-w-[16rem] max-w-[28rem]",
    cell: (r) => {
      const notes = [r.notes, r.last_run_note].filter(Boolean).join(" ");
      return notes ? <span className="whitespace-pre-wrap text-muted-foreground">{notes}</span> : muted("None");
    },
    csv: (r) => [r.notes, r.last_run_note].filter(Boolean).join(" "),
  },
];

/** The written register of routines for this module and client. There is nothing here that starts or approves one. */
export function RoutinesTab({ routines }: { routines: RoutineRow[] }) {
  return (
    <div className="space-y-3">
      <p className="flex items-start gap-2 rounded-md border bg-card p-3 text-sm">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span>{ROUTINES_NOTICE}</span>
      </p>
      <RecordTable
        name="Routines"
        rows={routines}
        getId={(r) => r.id}
        columns={COLUMNS}
        searchText={(r) => `${r.name} ${r.description ?? ""} ${r.notes ?? ""}`}
        initialSort={{ key: "name", direction: "asc" }}
        filters={[
          {
            key: "state",
            label: "Filter by state",
            allLabel: "All states",
            value: (r) => r.state,
            options: optionsFrom(ROUTINE_STATES, (v) => ROUTINE_STATE_LABELS[v]),
          },
        ]}
        exportable
        emptyText="No routines are registered for this module or client."
      />
    </div>
  );
}
