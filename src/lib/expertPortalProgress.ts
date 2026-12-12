import type { PortalProfile } from "@/lib/expertPortal";

export type TabKey = "overview" | "profile" | "photos" | "credentials" | "links" | "approvals" | "knowledge";

export const TAB_LABELS: Record<TabKey, string> = {
  overview: "Overview",
  profile: "Profile",
  photos: "Photos",
  credentials: "Credentials",
  links: "Links & features",
  approvals: "Approvals",
  knowledge: "Your knowledge",
};

export interface ChecklistItem {
  key: string;
  label: string;
  /** What to do when it is not done. */
  hint: string;
  done: boolean;
  /** The tab where it is done. */
  tab: TabKey;
}

const filled = (s: string | null | undefined) => (s ?? "").trim().length > 0;

/** What is done and what is missing. The same list drives the Overview checklist and the first-visit guide's progress. */
export function buildChecklist(p: PortalProfile): ChecklistItem[] {
  const images = p.images ?? [];
  return [
    { key: "photo", label: "Main photo", hint: "Add a clear photo of yourself.", done: images.some((i) => i.kind === "main") || filled(p.details.headshot_url), tab: "profile" },
    { key: "about", label: "Role and short bio", hint: "Say who you are in a few sentences.", done: filled(p.expert.role_title) && filled(p.details.short_bio), tab: "profile" },
    { key: "story", label: "Longer bio", hint: "Tell your story and your experience.", done: filled(p.details.long_bio), tab: "profile" },
    { key: "topics", label: "Topics you can speak to", hint: "List what people can ask you about.", done: (p.details.preferred_topics ?? []).length > 0, tab: "profile" },
    { key: "credentials", label: "Licences, certifications or awards", hint: "Add at least one.", done: p.credentials.length > 0, tab: "credentials" },
    { key: "memberships", label: "Memberships", hint: "Add an association or chamber you belong to.", done: p.memberships.length > 0, tab: "credentials" },
    { key: "links", label: "Profile links", hint: "Add a link to your LinkedIn or bio page.", done: p.profile_links.length > 0, tab: "links" },
  ];
}

export const progressOf = (items: ChecklistItem[]) => ({ done: items.filter((i) => i.done).length, total: items.length });

/** The first name, for a greeting. */
export const firstName = (full: string) => full.trim().split(/\s+/)[0] ?? full;
