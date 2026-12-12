import { ArrowRight, Check, ExternalLink, Inbox, Newspaper, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  COVERAGE_LABELS, PERMISSION_LABELS, PERMISSION_STATUS_LABELS, safeHref, type Call, type PortalProfile,
} from "@/lib/expertPortal";
import { TAB_LABELS, buildChecklist, firstName, progressOf, type TabKey } from "@/lib/expertPortalProgress";
import { Empty, Panel, primaryButton, secondaryButton } from "./ui";
import { ApprovalsPanel } from "./Approvals";

/** A ring that fills as the profile is completed. Colour is not the only signal: the numbers are written beside it. */
function ProgressRing({ done, total }: { done: number; total: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-20 w-20 shrink-0" role="img" aria-label={`${done} of ${total} steps done`}>
      <svg viewBox="0 0 80 80" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="40" cy="40" r={r} fill="none" strokeWidth="8" className="stroke-stone-200" />
        <circle cx="40" cy="40" r={r} fill="none" strokeWidth="8" strokeLinecap="round" className="stroke-[#0a7d3b] motion-safe:transition-[stroke-dashoffset] motion-safe:duration-700"
          strokeDasharray={c} strokeDashoffset={c * (1 - (total ? done / total : 0))} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-lg font-semibold text-stone-900" aria-hidden="true">{done}/{total}</span>
    </div>
  );
}

export function PermissionsCard({ profile }: { profile: PortalProfile }) {
  return (
    <Panel title="What you've agreed to" description="What you have allowed us to do. To change any of this, contact your Spearlance contact.">
      {profile.permissions.length === 0 ? (
        <Empty icon={ShieldCheck} title="You haven't agreed to anything yet">
          Nothing is shared or published in your name until you say so.
        </Empty>
      ) : (
        <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200">
          {profile.permissions.map((p, i) => (
            <li key={`${p.permission_type}-${i}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <span className="text-[0.95rem] font-medium text-stone-900">{PERMISSION_LABELS[p.permission_type] ?? p.permission_type}</span>
              <span className="text-sm text-stone-600">
                {PERMISSION_STATUS_LABELS[p.status] ?? p.status}
                {p.granted_on ? `, from ${p.granted_on}` : ""}
                {p.expires_on ? ` until ${p.expires_on}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function FeaturedIn({ profile }: { profile: PortalProfile }) {
  return (
    <Panel title="Featured in" description="Where you have been quoted or mentioned. Spearlance adds these for you.">
      {profile.media_features.length === 0 ? (
        <Empty icon={Newspaper} title="Nothing here yet">
          When we find press, quotes or interviews that feature you, they will show up here.
        </Empty>
      ) : (
        <ul className="space-y-3">
          {profile.media_features.map((m, i) => (
            <li key={`${m.feature_url}-${i}`} className="rounded-xl border border-stone-200 bg-white p-4">
              <p className="text-base font-medium text-stone-900">{m.publication}</p>
              <p className="text-sm text-stone-600">{COVERAGE_LABELS[m.coverage_type] ?? m.coverage_type}{m.published_date ? `, ${m.published_date}` : ""}</p>
              {safeHref(m.feature_url) && (
                <a className="mt-1.5 inline-flex max-w-full items-center gap-1 break-all text-sm font-medium text-[#0a6a32] underline underline-offset-2" href={safeHref(m.feature_url)} target="_blank" rel="noopener noreferrer nofollow">
                  <span className="min-w-0 break-all">{m.feature_url}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export { KnowledgePanel as KnowledgeTab } from "./Knowledge";

export function ApprovalsTab({ profile, call, onProfile }: { profile: PortalProfile; call: Call; onProfile: (p: PortalProfile) => void }) {
  return <ApprovalsPanel profile={profile} call={call} onProfile={onProfile} />;
}

/** Pitches plus statements that wait for the expert. Older answers carried only the (always empty) approvals list. */
export const waitingCount = (profile: PortalProfile): number => profile.waiting_count ?? profile.approvals.length;
/** The two parts. An older answer has only the total, which then counts pitches. */
export const waitingPitches = (profile: PortalProfile): number => profile.waiting_pitches ?? (profile.waiting_knowledge === undefined ? waitingCount(profile) : Math.max(0, waitingCount(profile) - profile.waiting_knowledge));
export const waitingKnowledge = (profile: PortalProfile): number => profile.waiting_knowledge ?? 0;

export function Overview({ profile, goTo }: { profile: PortalProfile; goTo: (t: TabKey) => void }) {
  const items = buildChecklist(profile);
  const { done, total } = progressOf(items);
  const next = items.find((i) => !i.done);
  const confirmedCount = [...profile.credentials, ...profile.memberships, ...profile.profile_links, ...(profile.images ?? [])].filter((x) => x.review === "confirmed").length;
  const features = profile.media_features.slice(0, 3);
  const waiting = waitingCount(profile);
  const wPitches = waitingPitches(profile);
  const wKnowledge = waitingKnowledge(profile);

  const waitingPanel = (
    <Panel title="Waiting for you">
      {waiting === 0 ? (
        <Empty icon={Inbox} title="Nothing right now">
          When we find an opportunity that fits your expertise, you will see it here.
        </Empty>
      ) : (
        <div className="space-y-3">
          <p className="text-[0.95rem] text-stone-800">
            <span className="text-3xl font-semibold text-stone-900">{waiting}</span>{" "}
            {waiting === 1 ? "thing needs" : "things need"} you.
          </p>
          <ul className="space-y-1 text-[0.95rem] text-stone-800">
            {wPitches > 0 && <li>{wPitches} {wPitches === 1 ? "pitch needs" : "pitches need"} your approval.</li>}
            {wKnowledge > 0 && <li>{wKnowledge} {wKnowledge === 1 ? "statement needs" : "statements need"} you to check it.</li>}
          </ul>
          <div className="flex flex-wrap gap-3">
            {wPitches > 0 && <Button type="button" className={primaryButton} onClick={() => goTo("approvals")}>See the pitches</Button>}
            {wKnowledge > 0 && <Button type="button" className={wPitches > 0 ? secondaryButton : primaryButton} variant={wPitches > 0 ? "outline" : "default"} onClick={() => goTo("knowledge")}>Check your statements</Button>}
          </div>
        </div>
      )}
    </Panel>
  );

  return (
    <div className="space-y-6">
      <Panel>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <ProgressRing done={done} total={total} />
          <div className="min-w-0 flex-1 space-y-1.5">
            <h2 className="text-2xl font-semibold tracking-tight text-stone-900">Welcome, {firstName(profile.expert.name)}</h2>
            <p className="max-w-prose text-[0.95rem] leading-relaxed text-stone-600">
              {next
                ? `You've done ${done} of ${total} steps. The more we know about you, the better we can match you with the right opportunities.`
                : "Your page is complete. You can change anything at any time, and your Spearlance team reviews every change."}
            </p>
          </div>
          {next && (
            <Button type="button" className={`${primaryButton} w-full shrink-0 sm:w-auto`} onClick={() => goTo(next.tab)}>
              Next: {next.label.toLowerCase()}
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      </Panel>

      {waiting > 0 && waitingPanel}

      <Panel title="Your checklist" description="Each step opens the page where you can do it.">
        <ul className="divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200">
          {items.map((i) => (
            <li key={i.key} className="flex items-center gap-3 bg-white px-4 py-3">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${i.done ? "bg-[#0a7d3b] text-white" : "border-2 border-stone-300 text-transparent"}`}
                aria-hidden="true"
              >
                <Check className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[0.95rem] font-medium text-stone-900">
                  {i.label}
                  <span className="sr-only">{i.done ? " (done)" : " (not done yet)"}</span>
                </p>
                {!i.done && <p className="text-sm text-stone-600">{i.hint}</p>}
              </div>
              <Button
                type="button"
                variant="ghost"
                className="h-10 shrink-0 px-3 text-[#0a6a32] hover:bg-emerald-50 hover:text-[#085a2a]"
                onClick={() => goTo(i.tab)}
                aria-label={`${i.done ? "Edit" : "Add"} ${i.label.toLowerCase()} (opens the ${TAB_LABELS[i.tab]} page)`}
              >
                {i.done ? "Edit" : "Add"}
              </Button>
            </li>
          ))}
        </ul>
      </Panel>

      <div className="grid gap-6 md:grid-cols-2">
        {waiting === 0 && waitingPanel}
        <Panel title="What Spearlance has added for you">
          {features.length === 0 && confirmedCount === 0 ? (
            <Empty icon={Sparkles} title="Nothing added yet">
              When we find press, quotes or listings for you, or confirm something you have shared, it will show up here.
            </Empty>
          ) : (
            <div className="space-y-4">
              {confirmedCount > 0 && (
                <p className="flex items-start gap-2 text-[0.95rem] text-stone-800">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#0a7d3b]" aria-hidden="true" />
                  <span>{confirmedCount} {confirmedCount === 1 ? "thing has" : "things have"} been confirmed by Spearlance.</span>
                </p>
              )}
              {features.length > 0 && (
                <ul className="space-y-2">
                  {features.map((m, i) => (
                    <li key={`${m.feature_url}-${i}`} className="rounded-lg border border-stone-200 px-3 py-2">
                      <p className="text-[0.95rem] font-medium text-stone-900">{m.publication}</p>
                      <p className="text-sm text-stone-600">{COVERAGE_LABELS[m.coverage_type] ?? m.coverage_type}{m.published_date ? `, ${m.published_date}` : ""}</p>
                    </li>
                  ))}
                </ul>
              )}
              {profile.media_features.length > 0 && (
                <Button type="button" variant="link" className="h-auto p-0 text-[#0a6a32]" onClick={() => goTo("links")}>See everything you're featured in</Button>
              )}
            </div>
          )}
        </Panel>
      </div>

      <PermissionsCard profile={profile} />
    </div>
  );
}
