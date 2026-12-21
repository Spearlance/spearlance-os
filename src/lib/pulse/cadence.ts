export type Frequency = "weekly" | "fortnightly" | "monthly" | "off";

export interface PulseCadence {
  channel: "sms" | "email";
  digest: Frequency;
  expertRequests: Frequency;
  weekday: number;
  hour: number;
  monthlyReport: boolean;
  leadCheckIn: boolean;
  urgentOpportunities: boolean;
  reminderDays: number;
  paused: boolean;
}

export const defaultCadence: PulseCadence = {
  channel: "sms", digest: "weekly", expertRequests: "fortnightly",
  weekday: 1, hour: 10, monthlyReport: true, leadCheckIn: true,
  urgentOpportunities: true, reminderDays: 3, paused: false,
};

const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric",
  hour: "numeric", hourCycle: "h23",
});
const displayDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", weekday: "short", month: "short", day: "numeric",
});

export const hourLabel = (hour: number) => `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`;

// This forecasts staff reviews only. It never creates a job, a recipient or a message.
export function previewReviews(value: PulseCadence, now = new Date()) {
  const reviews: { label: string; topics: string[] }[] = [];
  if (value.paused) return reviews;

  // Advance Eastern calendar dates in UTC arithmetic so DST and the viewer's zone
  // cannot shift a weekday or change the selected wall-clock hour.
  const parts = Object.fromEntries(eastern.formatToParts(now).map(p => [p.type, Number(p.value)]));
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const offset = (value.weekday - date.getUTCDay() + 7) % 7;
  date.setUTCDate(date.getUTCDate() + (offset || (parts.hour >= value.hour ? 7 : 0)));

  // Fixed Monday anchor keeps alternating weeks stable between visits and across years.
  for (let i = 0; i < 16 && reviews.length < 3; i++, date.setUTCDate(date.getUTCDate() + 7)) {
    const week = Math.floor((date.getTime() - Date.UTC(2026, 0, 5)) / 604800000);
    const monthly = date.getUTCDate() <= 7;
    const due = (f: Frequency) => f === "weekly" || (f === "fortnightly" && week % 2 === 0) || (f === "monthly" && monthly);
    const topics: string[] = [];
    if (due(value.digest)) topics.push("Pulse update");
    if (due(value.expertRequests)) topics.push("Expert questions");
    if (monthly && value.monthlyReport) topics.push("Performance report");
    if (monthly && value.leadCheckIn) topics.push("Lead quality check-in");
    if (topics.length) reviews.push({ label: `${displayDate.format(date)} · ${hourLabel(value.hour)} ET`, topics });
  }
  return reviews;
}

export function nextReview(value: PulseCadence, now = new Date()): string {
  return previewReviews(value, now)[0]?.label ?? "Paused";
}
