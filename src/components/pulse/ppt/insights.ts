import type { Observation } from "@/design/Trend";

// A preview uses aggregate observations only. Do not pass raw analytics,
// inquiries or an authenticated client record into the presentation layer.
export type Insights = {
  comparison: string;
  weekly: Record<string, Observation[]>;
  search?: {
    clicks: number; impressions: number; previousClicks?: number; previousImpressions?: number;
    aiClicks?: number; aiImpressions?: number; previousAiClicks?: number; previousAiImpressions?: number;
    pages?: { path: string; clicks: number; impressions: number }[];
  };
  platforms?: { name: string; answers: number; mentions: number; citations: number; flagged?: number }[];
  emptyAnswers?: number;
  referrals?: { source: string; sessions: number; period: string; partial: boolean };
  profileMonth?: string;
  reviews?: { city: string; count: number; rating: number }[];
  missing: string[];
};

export const num = (value: number) => value.toLocaleString("en-US");
export const pct = (value: number, total: number, digits = 1) =>
  total > 0 ? (value / total).toLocaleString("en-US", { style: "percent", maximumFractionDigits: digits }) : "Unavailable";
