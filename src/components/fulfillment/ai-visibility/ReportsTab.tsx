import { AnswerReviews } from "./AnswerReviews";
import { DetailPanel } from "../shared/DetailPanel";
import { REPORT_STATUS_LABELS, monthName, percent, platformLabel, whole, type AiReport } from "@/lib/fulfillment/aiVisibility";
import { formatDate } from "@/lib/fulfillment/records";
import { TonePill } from "../shared/badges";
import { RecordTable, type Column } from "../shared/RecordTable";
import { EmptyCard } from "../shared/states";

/** The monthly reports. Their figures are worked out from the recorded answers; a person reviews them in the app. */
export function ReportsTab({ reports, clientId }: { reports: AiReport[]; clientId?: string }) {
  if (reports.length === 0) {
    return (
      <EmptyCard>
        No monthly report exists for this client yet. A monthly report is worked out from the recorded answers for that
        month. It is created through the Fulfillment API, then reviewed by a person.
      </EmptyCard>
    );
  }
  const columns: Column<AiReport>[] = [
    { key: "month", label: "Month", cell: (r) => monthName(r.reporting_month), sort: (r) => r.reporting_month, className: "whitespace-nowrap" },
    { key: "platform", label: "Platforms", cell: (r) => platformLabel(r.ai_platform), sort: (r) => r.ai_platform },
    {
      key: "status",
      label: "Status",
      cell: (r) => (
        <TonePill tone={r.report_status === "final" ? "green" : r.report_status === "reviewed" ? "sky" : "amber"}>
          {REPORT_STATUS_LABELS[r.report_status] ?? r.report_status}
        </TonePill>
      ),
      sort: (r) => r.report_status,
      csv: (r) => REPORT_STATUS_LABELS[r.report_status] ?? r.report_status,
    },
    { key: "valid", label: "Answers checked", cell: (r) => whole(r.valid_responses), sort: (r) => r.valid_responses, numeric: true },
    { key: "mentions", label: "Name the business", cell: (r) => percent(r.mention_rate), sort: (r) => r.mention_rate, numeric: true },
    { key: "share", label: "Citation share", cell: (r) => percent(r.citation_share), sort: (r) => r.citation_share, numeric: true },
    { key: "recs", label: "Recommended", cell: (r) => whole(r.explicit_recommendations), sort: (r) => r.explicit_recommendations, numeric: true },
    {
      key: "computed",
      label: "Worked out on",
      cell: (r) => (r.computed_at ? formatDate(r.computed_at) : "Not recorded"),
      sort: (r) => r.computed_at,
      className: "whitespace-nowrap",
    },
  ];
  return (
    <RecordTable
      name="AI visibility monthly reports"
      rows={reports}
      getId={(r) => r.id}
      columns={columns}
      exportable
      initialSort={{ key: "month", direction: "desc" }}
      emptyText="No report matches."
      detailLabel="Monthly answer reviews"
      detail={clientId ? (r, close) => {
        const from = r.reporting_month.slice(0, 7) + "-01";
        const end = new Date(from + "T00:00:00Z");
        end.setUTCMonth(end.getUTCMonth() + 1, 0);
        const range = { from, to: end.toISOString().slice(0, 10) };
        return <DetailPanel eyebrow={platformLabel(r.ai_platform)} title={monthName(from)} onClose={close}>
          <p className="text-sm">Current reviews for this month and platform. The saved report remains unchanged.</p>
          <AnswerReviews clientId={clientId} range={range} platform={r.ai_platform} />
        </DetailPanel>;
      } : undefined}
    />
  );
}
