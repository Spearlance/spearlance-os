import { useState } from "react";
import { ArrowLeft, ArrowRight, Check, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Call, PortalProfile } from "@/lib/expertPortal";
import { buildChecklist } from "@/lib/expertPortalProgress";
import { MainPhoto } from "./PhotoUploader";
import { ProfileForm } from "./ProfileFields";
import { CredentialsList, LinksList, MembershipsList } from "./Records";
import { Panel, Status, describeError, primaryButton, secondaryButton } from "./ui";

/**
 * The first-visit guide. It does not have forms of its own: every step is one of the forms the tabs use, so there is one
 * set of forms to keep right. Every step can be skipped, and what is saved is kept as you go.
 */
const STEPS = [
  { key: "about", title: "Your role and short bio", intro: "Start with who you are. A couple of sentences is plenty." },
  { key: "photo", title: "Your photo", intro: "People trust a face. Choose a clear photo of yourself." },
  { key: "story", title: "Your longer bio", intro: "Your story, your experience, and what makes you the right person to ask." },
  { key: "topics", title: "Topics and availability", intro: "What can you talk about, and when are you free?" },
  { key: "credentials", title: "Licences, certifications and awards", intro: "Add anything that shows you know your trade. You can add more later." },
  { key: "memberships", title: "Memberships", intro: "Associations, chambers of commerce and partnerships you belong to." },
  { key: "links", title: "Your profiles elsewhere", intro: "Where people can find you online, like LinkedIn or a company bio page." },
  { key: "submit", title: "Ready to send it in?", intro: "You can keep editing afterwards. Nothing is published without your Spearlance team reviewing it." },
] as const;

export function Onboarding({ profile, call, onProfile, onSubmitted, onLeave }: {
  profile: PortalProfile; call: Call; onProfile: (p: PortalProfile) => void; onSubmitted: (p: PortalProfile) => void; onLeave: () => void;
}) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = STEPS[step];
  const next = () => setStep((s) => Math.min(s + 1, STEPS.length - 1));
  const mainImage = (profile.images ?? []).find((i) => i.kind === "main") ?? null;
  const list = ["credentials", "memberships", "links"].includes(current.key);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await call<{ profile: PortalProfile }>("submit_onboarding", {});
      onSubmitted(out.profile);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const items = buildChecklist(profile);

  return (
    <div className="space-y-5">
      <Panel>
        <div className="space-y-3">
          <h2 className="text-2xl font-semibold tracking-tight text-stone-900">Welcome. Let's set up your page</h2>
          <p className="max-w-prose text-[0.95rem] leading-relaxed text-stone-600">
            Answer what you can. Every step can be skipped, and what you save is kept as you go.
          </p>
          <div className="pt-1">
            <p className="mb-2 text-sm font-medium text-stone-800">Step {step + 1} of {STEPS.length}: {current.title}</p>
            <div className="flex gap-1.5" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1} aria-label="Progress">
              {STEPS.map((s, i) => (
                <span key={s.key} className={`h-2 flex-1 rounded-full motion-safe:transition-colors ${i <= step ? "bg-[#0a7d3b]" : "bg-stone-200"}`} />
              ))}
            </div>
          </div>
        </div>
      </Panel>

      <Panel title={current.title} description={current.intro}>
        {current.key === "about" && <ProfileForm key="about" profile={profile} call={call} onProfile={onProfile} fields={["role_title", "short_bio"]} submitLabel="Save and continue" onSaved={next} />}
        {current.key === "photo" && (
          <div className="space-y-5">
            <MainPhoto name={profile.expert.name} image={mainImage} imageCount={(profile.images ?? []).length} call={call} onProfile={onProfile} />
            {mainImage && <Button type="button" className={primaryButton} onClick={next}>Continue<ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" /></Button>}
          </div>
        )}
        {current.key === "story" && <ProfileForm key="story" profile={profile} call={call} onProfile={onProfile} fields={["long_bio"]} submitLabel="Save and continue" onSaved={next} />}
        {current.key === "topics" && <ProfileForm key="topics" profile={profile} call={call} onProfile={onProfile} fields={["preferred_topics", "availability_notes"]} submitLabel="Save and continue" onSaved={next} />}
        {current.key === "credentials" && <CredentialsList profile={profile} call={call} onProfile={onProfile} />}
        {current.key === "memberships" && <MembershipsList profile={profile} call={call} onProfile={onProfile} />}
        {current.key === "links" && <LinksList profile={profile} call={call} onProfile={onProfile} />}
        {current.key === "submit" && (
          <div className="space-y-5">
            <ul className="space-y-2">
              {items.map((i) => (
                <li key={i.key} className="flex items-center gap-3 text-[0.95rem] text-stone-800">
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${i.done ? "bg-[#0a7d3b] text-white" : "border-2 border-stone-300 text-transparent"}`} aria-hidden="true">
                    <Check className="h-3.5 w-3.5" />
                  </span>
                  <span>{i.label}<span className="sr-only">{i.done ? " (done)" : " (skipped for now)"}</span></span>
                </li>
              ))}
            </ul>
            <p className="text-[0.95rem] text-stone-700">When you submit, your Spearlance team is told you are ready and will review what you have shared. You can keep editing afterwards.</p>
            <div className="flex flex-wrap items-center gap-4">
              <Button type="button" className={primaryButton} onClick={submit} disabled={busy}>
                <Send className="mr-2 h-4 w-4" aria-hidden="true" />
                {busy ? "Submitting..." : "Submit for review"}
              </Button>
              <Status error={error} saved={false} />
            </div>
          </div>
        )}
        <div className="mt-7 flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-5">
          <Button type="button" variant="ghost" className="h-11 text-stone-800" onClick={() => setStep((s) => Math.max(s - 1, 0))} disabled={step === 0}>
            <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
            Back
          </Button>
          {current.key !== "submit" && (
            <Button type="button" variant="outline" className={secondaryButton} onClick={next}>
              {list ? "Continue" : "Skip for now"}
            </Button>
          )}
        </div>
      </Panel>

      <div className="text-center">
        <Button type="button" variant="link" className="text-[#0a6a32]" onClick={onLeave}>Skip the guide and see my full page</Button>
      </div>
    </div>
  );
}
