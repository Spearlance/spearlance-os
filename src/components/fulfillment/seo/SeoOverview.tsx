import { Bar, BarChart, Cell, LabelList, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/fulfillment/records";
import type { BucketCount, SeoOverviewStats } from "@/lib/fulfillment/seo";

function Tile({ label, value, note, testId }: { label: string; value: string; note?: string; testId: string }) {
  return (
    <li className="rounded-md border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold leading-none tabular-nums" data-testid={testId}>
        {value}
      </p>
      {note && <p className="mt-2 text-xs text-muted-foreground">{note}</p>}
    </li>
  );
}

const POSITION_FILL = "hsl(217 71% 50%)";
const NEUTRAL_FILL = "hsl(var(--muted-foreground) / 0.35)";
const SEVERITY_FILLS: Record<string, string> = {
  critical: "hsl(0 72% 45%)",
  high: "hsl(32 90% 45%)",
  medium: "hsl(199 80% 42%)",
  low: "hsl(215 16% 55%)",
  info: NEUTRAL_FILL,
};

interface ChartProps<K extends string> {
  title: string;
  description: string;
  /** Heading of the first column of the table that mirrors the chart. */
  categoryHeading: string;
  countHeading: string;
  data: BucketCount<K>[];
  fill: (key: K) => string;
  emptyText: string;
}

/**
 * A small horizontal bar chart with every bar labelled by name and value.
 * The picture is hidden from screen readers; the same figures are in a table
 * right after it, which is what assistive technology reads.
 */
function CountChart<K extends string>({
  title,
  description,
  categoryHeading,
  countHeading,
  data,
  fill,
  emptyText,
}: ChartProps<K>) {
  const total = data.reduce((sum, d) => sum + d.count, 0);
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
        <p className="text-xs text-muted-foreground">{description}</p>
      </CardHeader>
      <CardContent>
        {total === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">{emptyText}</p>
        ) : (
          <div aria-hidden="true">
            <ResponsiveContainer width="100%" height={data.length * 36 + 8}>
              <BarChart
                data={data}
                layout="vertical"
                margin={{ top: 0, right: 32, bottom: 0, left: 0 }}
                barCategoryGap={8}
              >
                <XAxis type="number" hide allowDecimals={false} domain={[0, "dataMax"]} />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={112}
                  tickLine={false}
                  axisLine={false}
                  fontSize={12}
                  tick={{ fill: "hsl(var(--foreground))" }}
                />
                <Bar dataKey="count" radius={[0, 4, 4, 0]} minPointSize={2} isAnimationActive={false}>
                  {data.map((d) => (
                    <Cell key={d.key} fill={fill(d.key)} />
                  ))}
                  <LabelList dataKey="count" position="right" fontSize={12} fill="hsl(var(--foreground))" />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
        <table className="sr-only">
          <caption>{title}</caption>
          <thead>
            <tr>
              <th scope="col">{categoryHeading}</th>
              <th scope="col">{countHeading}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.key}>
                <th scope="row">{d.label}</th>
                <td data-testid={`chart-${d.key}`}>{d.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

/** Headline counts and two small charts. Every figure is counted from the rows in the other tabs. */
export function SeoOverview({ stats, marketSelected }: { stats: SeoOverviewStats; marketSelected?: boolean }) {
  const urgent = [
    stats.openCritical > 0 ? `${stats.openCritical} critical` : null,
    stats.openHigh > 0 ? `${stats.openHigh} high` : null,
  ].filter(Boolean);

  return (
    <div className="space-y-4">
      <ul
        className={marketSelected ? "grid grid-cols-2 gap-2" : "grid grid-cols-2 gap-2 lg:grid-cols-5"}
        aria-label="Summary"
      >
        <Tile
          label="Keywords tracked"
          value={`${stats.keywordsTracked} of ${stats.keywordsTotal}`}
          note="Tracked keywords out of all keywords on record."
          testId="seo-stat-keywords"
        />
        {!marketSelected && (
          <>
            <Tile
              label="Open technical issues"
              value={String(stats.openIssues)}
              note={
                stats.openIssues === 0
                  ? "Nothing open."
                  : urgent.length > 0
                    ? `Includes ${urgent.join(" and ")}.`
                    : "None critical or high."
              }
              testId="seo-stat-issues"
            />
            <Tile label="Competitors" value={String(stats.competitors)} testId="seo-stat-competitors" />
            <Tile label="Keyword gaps" value={String(stats.keywordGaps)} testId="seo-stat-gaps" />
          </>
        )}
        <Tile
          label="Latest ranking date"
          value={stats.latestRankingDate ? formatDate(stats.latestRankingDate) : "None yet"}
          testId="seo-stat-latest"
        />
      </ul>

      <div className={marketSelected ? "grid" : "grid gap-4 lg:grid-cols-2"}>
        <CountChart
          title="Where tracked keywords rank"
          description="Tracked keywords by their latest measured position. Not measured means no position is on record; it is not counted as a poor position."
          categoryHeading="Position"
          countHeading="Keywords"
          data={stats.positionDistribution}
          fill={(key) => (key === "not_measured" ? NEUTRAL_FILL : POSITION_FILL)}
          emptyText="No tracked keywords yet."
        />
        {!marketSelected && (
          <CountChart
            title="Open issues by severity"
            description="Technical issues that are open, in progress or came back."
            categoryHeading="Severity"
            countHeading="Open issues"
            data={stats.openIssuesBySeverity}
            fill={(key) => SEVERITY_FILLS[key] ?? NEUTRAL_FILL}
            emptyText="No open technical issues."
          />
        )}
      </div>
    </div>
  );
}
