import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  changeLabel,
  monthName,
  percent,
  platformLabel,
  pointChange,
  whole,
  type AiEntityShare,
  type AiOverview as Overview,
  type AiTrendPoint,
} from "@/lib/fulfillment/aiVisibility";
import { EmptyCard } from "../shared/states";

const CLIENT_COLOR = "hsl(199 80% 38%)";
const SERIES_COLORS = ["hsl(199 80% 38%)", "hsl(32 90% 42%)", "hsl(150 55% 32%)", "hsl(280 45% 45%)", "hsl(0 65% 45%)", "hsl(215 16% 45%)"];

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

/** The headline figures for the period, each against the period before it. */
export function SummaryTiles({ overview }: { overview: Overview }) {
  const s = overview.summary;
  const p = overview.previous_period.summary;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Summary for the selected period">
      <Tile
        testId="tile-checks"
        label="Answers checked"
        value={whole(s.valid_responses)}
        note={`${whole(s.prompts_tested)} questions${s.failed_responses ? `, ${s.failed_responses} failed or empty not counted` : ""}`}
      />
      <Tile
        testId="tile-mention-rate"
        label="Answers that name the business"
        value={percent(s.mention_rate)}
        note={`${whole(s.brand_mentions)} of ${whole(s.valid_responses)}. ${changeLabel(pointChange(s.mention_rate, p.mention_rate))}`}
      />
      <Tile
        testId="tile-citation-share"
        label="Citation share"
        value={percent(s.citation_share)}
        note={`${whole(s.website_citations)} of ${whole(s.total_citations)} cited links are the client's own. ${changeLabel(pointChange(s.citation_share, p.citation_share))}`}
      />
      <Tile
        testId="tile-position"
        label="Average position when named"
        value={s.average_position === null ? percent(null) : s.average_position.toFixed(1)}
        note="1 means named first among the brands in the answer. Not a search ranking."
      />
    </ul>
  );
}

interface TrendRow {
  period: string;
  label: string;
  [platform: string]: string | number | null;
}

/** One row per month with the mention rate of each platform and of all together. */
export function trendRows(points: AiTrendPoint[], field: "mention_rate" | "citation_share"): { rows: TrendRow[]; keys: string[] } {
  const keys = Array.from(new Set(points.map((p) => p.ai_platform))).sort((a, b) => (a === "all" ? -1 : b === "all" ? 1 : a.localeCompare(b)));
  const byPeriod = new Map<string, TrendRow>();
  for (const p of points) {
    const row = byPeriod.get(p.period_start) ?? { period: p.period_start, label: monthName(p.period_start) };
    row[p.ai_platform] = p[field] === null ? null : Math.round((p[field] as number) * 100);
    byPeriod.set(p.period_start, row);
  }
  return { rows: Array.from(byPeriod.values()).sort((a, b) => a.period.localeCompare(b.period)), keys };
}

export function TrendCard({ points }: { points: AiTrendPoint[] }) {
  if (points.length === 0) {
    return <EmptyCard>No checks are recorded in this period, so there is no trend to show yet.</EmptyCard>;
  }
  const mentions = trendRows(points, "mention_rate");
  const allPoints = points.filter((p) => p.ai_platform === "all").sort((a, b) => a.period_start.localeCompare(b.period_start));
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Visibility over time</CardTitle>
        <p className="text-sm text-muted-foreground">
          Share of answers each month that name the business, for all platforms together and for each platform.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="h-64 w-full" role="img" aria-label="Line chart of the share of answers that name the business, by month and platform">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={mentions.rows} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} />
              <YAxis unit="%" domain={[0, 100]} tick={{ fontSize: 12 }} width={40} />
              <Tooltip formatter={(v: number | string, name: string) => [`${v}%`, platformLabel(name)]} />
              <Legend formatter={(v: string) => platformLabel(v)} />
              {mentions.keys.map((k, i) => (
                <Line
                  key={k}
                  type="monotone"
                  dataKey={k}
                  stroke={k === "all" ? CLIENT_COLOR : SERIES_COLORS[(i % (SERIES_COLORS.length - 1)) + 1]}
                  strokeWidth={k === "all" ? 3 : 1.5}
                  strokeDasharray={k === "all" ? undefined : "4 3"}
                  dot={k === "all"}
                  connectNulls
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm" aria-label="Visibility by month, all platforms">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-1 pr-3 font-medium">Month</th>
                <th className="py-1 pr-3 text-right font-medium">Answers checked</th>
                <th className="py-1 pr-3 text-right font-medium">Name the business</th>
                <th className="py-1 pr-3 text-right font-medium">Citation share</th>
                <th className="py-1 text-right font-medium">Average position</th>
              </tr>
            </thead>
            <tbody>
              {allPoints.map((p) => (
                <tr key={p.period_start} className="border-b last:border-0">
                  <td className="py-1 pr-3">{monthName(p.period_start)}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{whole(p.valid_responses)}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{percent(p.mention_rate)}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{percent(p.citation_share)}</td>
                  <td className="py-1 text-right tabular-nums">{p.average_position === null ? percent(null) : p.average_position.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

const shareLabel = (s: AiEntityShare) => (s.entity_type === "client" ? `${s.name} (client)` : s.name);

/** The client's share of cited links and of named brands against each tracked competitor. */
export function ShareCard({ shares }: { shares: AiEntityShare[] }) {
  const hasData = shares.some((s) => s.mentions > 0 || s.citations > 0);
  if (!hasData) {
    return <EmptyCard>No brands or cited links are recorded in this period, so there is no share to compare yet.</EmptyCard>;
  }
  const data = shares.map((s) => ({
    name: shareLabel(s),
    "Citation share": s.citation_share === null ? 0 : Math.round(s.citation_share * 100),
    "Mention share": s.mention_share === null ? 0 : Math.round(s.mention_share * 100),
  }));
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Citation share against competitors</CardTitle>
        <p className="text-sm text-muted-foreground">
          Of all the links the answers cited, and all the brands they named, how much belongs to the client, to each tracked
          competitor and to everyone else. Worked out from the recorded answers.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="h-64 w-full" role="img" aria-label="Bar chart of citation share and mention share for the client and each competitor">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} />
              <YAxis unit="%" tick={{ fontSize: 12 }} width={40} />
              <Tooltip formatter={(v: number | string) => `${v}%`} />
              <Legend />
              <Bar dataKey="Citation share" fill={CLIENT_COLOR} isAnimationActive={false} />
              <Bar dataKey="Mention share" fill="hsl(32 90% 42%)" isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm" aria-label="Share of citations and mentions">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-1 pr-3 font-medium">Who</th>
                <th className="py-1 pr-3 text-right font-medium">Cited links</th>
                <th className="py-1 pr-3 text-right font-medium">Citation share</th>
                <th className="py-1 pr-3 text-right font-medium">Mentions</th>
                <th className="py-1 text-right font-medium">Mention share</th>
              </tr>
            </thead>
            <tbody>
              {shares.map((s) => (
                <tr key={`${s.entity_type}:${s.competitor_id ?? ""}`} className="border-b last:border-0">
                  <td className="py-1 pr-3">{shareLabel(s)}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{whole(s.citations)}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{percent(s.citation_share)}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{whole(s.mentions)}</td>
                  <td className="py-1 text-right tabular-nums">{percent(s.mention_share)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

/** One row per platform for the period. */
export function PlatformCard({ overview }: { overview: Overview }) {
  if (overview.platforms.length === 0) return null;
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">By platform</CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full text-sm" aria-label="Figures by platform">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-1 pr-3 font-medium">Platform</th>
              <th className="py-1 pr-3 text-right font-medium">Answers checked</th>
              <th className="py-1 pr-3 text-right font-medium">Name the business</th>
              <th className="py-1 pr-3 text-right font-medium">Citation share</th>
              <th className="py-1 text-right font-medium">Average position</th>
            </tr>
          </thead>
          <tbody>
            {overview.platforms.map((p) => (
              <tr key={p.ai_platform} className="border-b last:border-0">
                <td className="py-1 pr-3">{platformLabel(p.ai_platform)}</td>
                <td className="py-1 pr-3 text-right tabular-nums">{whole(p.valid_responses)}</td>
                <td className="py-1 pr-3 text-right tabular-nums">{percent(p.mention_rate)}</td>
                <td className="py-1 pr-3 text-right tabular-nums">{percent(p.citation_share)}</td>
                <td className="py-1 text-right tabular-nums">{p.average_position === null ? percent(null) : p.average_position.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

/** Units and cost of the check runs in the period. Records only: no budget is set or enforced. */
export function CostNote({ overview }: { overview: Overview }) {
  if (overview.costs.length === 0) return null;
  return (
    <p className="text-xs text-muted-foreground" data-testid="cost-note">
      Check runs in this period:{" "}
      {overview.costs
        .map(
          (c) =>
            `${c.source}: ${whole(c.runs)} ${c.runs === 1 ? "run" : "runs"}, ${whole(c.unit_count)} ${c.unit_type === "query" ? "queries" : c.unit_type + "s"}, ${
              c.cost_amount === null || !c.cost_currency ? "no cost recorded" : `${c.cost_amount.toFixed(2)} ${c.cost_currency}`
            }`,
        )
        .join("; ")}
      . No budget is set.
    </p>
  );
}
