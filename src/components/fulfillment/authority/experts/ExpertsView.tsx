import { useState } from "react";
import { useExperts } from "@/hooks/useExperts";
import { formatNumber, verificationLabel } from "@/lib/fulfillment/records";
import { expertVerification, stageLabel, NO_DETAILS, type ExpertRecord } from "@/lib/fulfillment/experts";
import { VerificationBadge } from "../../shared/badges";
import { RecordTable, type Column } from "../../shared/RecordTable";
import { AddButton } from "../../shared/edit/RecordTools";
import { EmptyCard, ErrorCard, LoadingCard } from "../../shared/states";
import { EntityForm } from "../AuthorityForms";
import { ExpertPanel } from "./ExpertPanel";

const COLUMNS: Column<ExpertRecord>[] = [
  { key: "name", label: "Name", className: "min-w-[12rem]", cell: (r) => r.entity.name, sort: (r) => r.entity.name },
  {
    key: "role",
    label: "Role",
    cell: (r) => r.entity.role_title || <span className="text-muted-foreground">Not recorded</span>,
    sort: (r) => r.entity.role_title,
  },
  {
    key: "stage",
    label: "Onboarding stage",
    cell: (r) => (r.details ? stageLabel(r.details.onboarding_stage) : <span className="text-muted-foreground">{NO_DETAILS}</span>),
    sort: (r) => (r.details ? stageLabel(r.details.onboarding_stage) : null),
    csv: (r) => (r.details ? stageLabel(r.details.onboarding_stage) : NO_DETAILS),
  },
  { key: "credentials", label: "Credentials", numeric: true, cell: (r) => formatNumber(r.counts.credentials), sort: (r) => r.counts.credentials },
  {
    key: "permissions",
    label: "Permissions in force",
    numeric: true,
    cell: (r) => formatNumber(r.counts.permissionsActive),
    sort: (r) => r.counts.permissionsActive,
  },
  { key: "media", label: "Media features", numeric: true, cell: (r) => formatNumber(r.counts.mediaFeatures), sort: (r) => r.counts.mediaFeatures },
  {
    key: "verification",
    label: "Verification",
    cell: (r) => <VerificationBadge status={expertVerification(r)} />,
    sort: (r) => verificationLabel(expertVerification(r)),
  },
];

/**
 * The experts of one client as a table. Selecting one opens everything
 * recorded about them: bio, credentials, memberships, permissions, services
 * and media features. People on the team can add and correct each of those.
 */
export function ExpertsView({ clientId }: { clientId: string | undefined }) {
  const { data, isLoading, isError, refetch, isFetching } = useExperts(clientId);
  const [adding, setAdding] = useState(false);

  if (isLoading) return <LoadingCard label="Loading the experts" />;
  if (isError || !data) return <ErrorCard title="The experts could not be loaded." onRetry={() => refetch()} retrying={isFetching} />;

  return (
    <section aria-labelledby="experts-title" className="space-y-3">
      <div className="space-y-1">
        <h2 id="experts-title" className="text-lg font-semibold">
          Experts
        </h2>
        <p className="text-sm text-muted-foreground">
          The named people who speak for the business. Select one to see their bio, credentials, memberships, permissions, services
          and media coverage.
        </p>
      </div>
      {adding && <EntityForm onOpenChange={setAdding} />}
      {data.experts.length === 0 ? (
        <div className="space-y-3">
          <EmptyCard>No experts have been recorded for this client yet.</EmptyCard>
          <AddButton label="Add expert" onClick={() => setAdding(true)} />
        </div>
      ) : (
        <RecordTable
          name="Experts"
          toolbar={<AddButton label="Add expert" onClick={() => setAdding(true)} />}
          rows={data.experts}
          getId={(r) => r.entity.id}
          columns={COLUMNS}
          searchText={(r) => `${r.entity.name} ${r.entity.role_title ?? ""} ${r.details?.preferred_topics.join(" ") ?? ""}`}
          initialSort={{ key: "name", direction: "asc" }}
          exportable
          emptyText="No experts have been recorded for this client yet."
          detailLabel="Expert details"
          detailWidth="wide"
          detail={(row, onClose) => <ExpertPanel key={row.entity.id} expert={row} onClose={onClose} />}
        />
      )}
    </section>
  );
}
