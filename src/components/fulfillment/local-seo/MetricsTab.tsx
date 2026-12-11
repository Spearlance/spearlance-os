import { NO_VALUE } from "@/lib/fulfillment/googleAds";
import { monthLabel, ratingLabel, type GbpMetricReport, type GbpProfile } from "@/lib/fulfillment/localSeo";
import { NOT_RECORDED } from "@/lib/fulfillment/records";
import { RecordTable, type Column } from "../shared/RecordTable";
import { EmptyCard } from "../shared/states";

const figure = (value: number | null | undefined) =>
  value === null || value === undefined ? NO_VALUE : value.toLocaleString("en-US");

function count(key: keyof GbpMetricReport & string, label: string): Column<GbpMetricReport> {
  return {
    key,
    label,
    numeric: true,
    cell: (m) => figure(m[key] as number | null),
    sort: (m) => m[key] as number | null,
  };
}

export function MetricsTab({ metrics, profiles }: { metrics: GbpMetricReport[]; profiles: GbpProfile[] }) {
  if (metrics.length === 0) {
    return (
      <EmptyCard>
        No monthly figures are recorded for this client yet. Calls, direction requests, website clicks, views, searches,
        reviews and rating will appear here by month once a collector records them. Live collection from Google is not
        connected yet.
      </EmptyCard>
    );
  }

  const names = new Map(profiles.map((p) => [p.id, p.business_name]));
  const profileName = (m: GbpMetricReport) => names.get(m.gbp_profile_id) ?? NOT_RECORDED;

  const columns: Column<GbpMetricReport>[] = [
    { key: "month", label: "Month", cell: (m) => monthLabel(m.reporting_month), sort: (m) => m.reporting_month, className: "whitespace-nowrap" },
    // The profile column is only worth its width when there is more than one profile.
    ...(profiles.length > 1
      ? [{ key: "profile", label: "Profile", cell: profileName, sort: profileName } as Column<GbpMetricReport>]
      : []),
    count("gbp_calls", "Calls"),
    count("gbp_direction_requests", "Directions"),
    count("gbp_website_clicks", "Site clicks"),
    count("gbp_profile_views", "Views"),
    count("gbp_searches", "Searches"),
    count("review_count", "Reviews"),
    {
      key: "rating",
      label: "Rating",
      numeric: true,
      cell: (m) => (m.average_rating === null || m.average_rating === undefined ? NO_VALUE : ratingLabel(m.average_rating)),
      sort: (m) => (m.average_rating === null ? null : Number(m.average_rating)),
    },
  ];

  return (
    <div className="space-y-2">
      <RecordTable
        name="Monthly profile figures"
        rows={metrics}
        getId={(m) => m.id}
        columns={columns}
        initialSort={{ key: "month", direction: "desc" }}
        exportable
        emptyText="No monthly figures are recorded."
      />
      <p className="text-xs text-muted-foreground">
        {NO_VALUE} means the figure was not reported for that month. It does not mean zero. Reviews is the total at the
        end of the month. These figures are recorded by a collector and cannot be edited here.
      </p>
    </div>
  );
}
