import type { AuthorityGraph } from "@/lib/fulfillment/authority";

// One deliberately small, client-facing projection. Never pass raw staff records to Pulse.
export interface PulseData {
  questions: {
    question: string;
    stage: string;
    pendingReview?: boolean;
    coverage: "unknown" | "unanswered" | "partial" | "adequate" | "needs_review";
    page?: string;
  }[];
  // Older frozen snapshots contain just the source list.
  graph?: AuthorityGraph;
  authority: { group: string; name: string; verified: boolean; url?: string }[];
  ranks: {
    keyword: string;
    location: string;
    channel: "Search" | "Maps";
    date: string;
    current: number;
    previous?: number;
    previousDate?: string;
    // Maps uses a count of top-three grid points, Search uses organic position.
    points?: number;
    grid?: import("./grids").RankGrid;
  }[];
  experts: { name: string; role?: string; features: number }[];
  opportunities: { title: string; outlet?: string; deadline?: string }[];
  metrics: { label: string; value: number; previous?: number; period: string }[];
  ai?: { checks: number; mentions: number; period: string };
}
