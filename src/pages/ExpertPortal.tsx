import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Award, BookOpenCheck, Building2, Clock, Inbox, Images, LayoutDashboard, Link2, Lock, LogOut, ShieldCheck, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import logoGreen from "@/assets/spearlance-logo.png";
import logoWhite from "@/assets/spearlance-logo-white.png";
import {
  PASSWORD_MAX, PASSWORD_MIN, PortalError, portalCall, type Call, type PortalProfile, type PortalSession,
} from "@/lib/expertPortal";
import { TAB_LABELS, type TabKey } from "@/lib/expertPortalProgress";
import { Gallery } from "@/components/expert-portal/Gallery";
import { Onboarding } from "@/components/expert-portal/Onboarding";
import { MainPhoto } from "@/components/expert-portal/PhotoUploader";
import { ProfileForm } from "@/components/expert-portal/ProfileFields";
import { CredentialsList, LinksList, MembershipsList } from "@/components/expert-portal/Records";
import { ApprovalsTab, FeaturedIn, KnowledgeTab, Overview, waitingKnowledge, waitingPitches } from "@/components/expert-portal/Sections";
import {
  BAND, ExpertAvatar, Field, Panel, PasswordInput, ReviewBadge, describeError, fieldClass, primaryButton,
} from "@/components/expert-portal/ui";

export { describeError };

/**
 * The expert's private approvals page, at /expert#<link token>. Public: no login, no sidebar, no
 * Supabase session and none of the app's Supabase client. Two factors: the link (from the address
 * fragment, which a browser never sends to any server) and a password. Everything the page knows
 * about the token and the session lives in memory only; nothing is written to storage or cookies,
 * so a reload asks for the password again. The chosen tab is component state only: nothing goes in
 * the address (its fragment holds the token) and there is no query string.
 */

type Stage = "loading" | "gone" | "setup" | "signin" | "app";

/* ------------------------------------------------------------------------------------------ */
/* Before sign-in                                                                              */
/* ------------------------------------------------------------------------------------------ */

/** A dark band across the top with the mark, and a calm card that overlaps it. */
function Frame({ children, narrow = true }: { children: ReactNode; narrow?: boolean }) {
  return (
    <main className="min-h-screen bg-[#f3f5f1]">
      <div className={`${BAND} pb-24 pt-8`}>
        <div className="mx-auto flex max-w-md items-center justify-center px-4">
          <img src={logoWhite} alt="Spearlance" className="h-11 w-auto" />
        </div>
      </div>
      <div className={`mx-auto -mt-16 w-full space-y-5 px-4 pb-12 ${narrow ? "max-w-md" : "max-w-3xl"}`}>{children}</div>
    </main>
  );
}

function GoneScreen() {
  return (
    <Frame>
      <Panel>
        <div className="space-y-3 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-700"><Lock className="h-6 w-6" aria-hidden="true" /></span>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">This link is no longer active</h1>
          <p className="text-[0.95rem] leading-relaxed text-stone-600">
            The link may have been replaced, or it may not be quite right. Please contact your Spearlance contact and they will send you a new one.
          </p>
        </div>
      </Panel>
    </Frame>
  );
}

function SignInScreen({ mode, onDone, token }: { mode: "setup" | "signin"; token: string; onDone: (s: PortalSession) => void }) {
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const setup = mode === "setup";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (setup) {
      if (password.length < PASSWORD_MIN) return setError(`Choose a password of at least ${PASSWORD_MIN} characters.`);
      if (password.length > PASSWORD_MAX) return setError(`Choose a password of at most ${PASSWORD_MAX} characters.`);
      if (password !== again) return setError("The two passwords do not match.");
    }
    setBusy(true);
    try {
      const out = setup
        ? await portalCall<PortalSession>("set_password", { setup_code: code.trim(), password }, token)
        : await portalCall<PortalSession>("sign_in", { password }, token);
      onDone(out);
    } catch (err) {
      if (err instanceof PortalError && err.failure === "locked") {
        setLocked(true);
        setError(null);
      } else if (err instanceof PortalError && err.failure === "invalid" && err.fields.includes("password")) {
        setError(`Choose a password of ${PASSWORD_MIN} or more characters that does not contain your name or the setup code.`);
      } else {
        setError(describeError(err));
      }
      if (err instanceof PortalError && err.failure === "not_found") onDone({ session: "", expires_at: "" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Frame>
      <Panel>
        <div className="space-y-6">
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
              {setup ? "Welcome. Let's set up your page" : "Sign in to your expert page"}
            </h1>
            <p className="text-[0.95rem] leading-relaxed text-stone-600">
              {setup
                ? "Enter the setup code your Spearlance contact sent you, then choose a password. You will use this password each time you open this page."
                : "Enter your password to open your page. For your security you will be asked for your password each visit."}
            </p>
          </div>
          {locked && (
            <div role="alert" className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
              <Clock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="space-y-1 text-[0.95rem]">
                <p className="font-semibold">Sign-in is paused for 15 minutes</p>
                <p>There were too many tries, so we paused sign-in to keep your page safe. Please try again in a little while, or contact your Spearlance contact.</p>
              </div>
            </div>
          )}
          <form onSubmit={submit} className="space-y-5" noValidate>
            {setup && (
              <Field id="setup-code" label="Setup code" hint="Ten letters and numbers. It can be used once.">
                <Input id="setup-code" className={`${fieldClass} font-mono tracking-wider`} autoComplete="off" autoCapitalize="characters" value={code} onChange={(e) => setCode(e.target.value)} maxLength={40} required aria-describedby="setup-code-hint" />
              </Field>
            )}
            <Field id="password" label={setup ? "Choose a password" : "Password"} hint={setup ? `At least ${PASSWORD_MIN} characters. A few words in a row works well.` : undefined}>
              <PasswordInput id="password" autoComplete={setup ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} maxLength={PASSWORD_MAX} required aria-describedby={setup ? "password-hint" : undefined} />
            </Field>
            {setup && (
              <Field id="password-again" label="Type the password again">
                <PasswordInput id="password-again" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} maxLength={PASSWORD_MAX} required />
              </Field>
            )}
            <div aria-live="polite" className="min-h-5">{error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}</div>
            <Button type="submit" className={`${primaryButton} w-full text-base`} disabled={busy || locked}>
              {busy ? "One moment..." : setup ? "Set password and continue" : "Sign in"}
            </Button>
          </form>
        </div>
      </Panel>
      <p className="flex items-start justify-center gap-2 px-2 text-center text-sm text-stone-600">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0a7d3b]" aria-hidden="true" />
        <span>This page is private to you. Never share the link, the setup code or your password.</span>
      </p>
    </Frame>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* After sign-in                                                                               */
/* ------------------------------------------------------------------------------------------ */

const TAB_ICONS: Record<TabKey, typeof Award> = {
  overview: LayoutDashboard, profile: UserRound, photos: Images, credentials: Award, links: Link2, approvals: Inbox, knowledge: BookOpenCheck,
};
const TAB_ORDER: TabKey[] = ["overview", "profile", "photos", "credentials", "links", "approvals", "knowledge"];

function Header({ profile, onSignOut }: { profile: PortalProfile; onSignOut: () => void }) {
  const main = (profile.images ?? []).find((i) => i.kind === "main");
  return (
    <header className={`${BAND} text-white`}>
      <div className="mx-auto max-w-3xl px-4 pb-8 pt-5 sm:px-6 sm:pb-10">
        <div className="flex items-center justify-between gap-3">
          <img src={logoWhite} alt="Spearlance" className="h-8 w-auto" />
          <Button type="button" variant="outline" className="h-10 border-white/30 bg-transparent px-4 text-white hover:bg-white/10 hover:text-white" onClick={onSignOut}>
            <LogOut className="mr-2 h-4 w-4" aria-hidden="true" />
            Sign out
          </Button>
        </div>
        <div className="mt-7 flex items-center gap-4 sm:gap-6">
          <ExpertAvatar name={profile.expert.name} url={main?.url} alt={main?.alt_text}
            className="h-20 w-20 shrink-0 rounded-full text-2xl ring-4 ring-[#19e06e]/70 sm:h-28 sm:w-28 sm:text-4xl" />
          <div className="min-w-0 space-y-1">
            <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-4xl">{profile.expert.name}</h1>
            {profile.expert.role_title && <p className="break-words text-base text-white/85 sm:text-lg">{profile.expert.role_title}</p>}
            {profile.business_name && (
              <p className="flex items-center gap-1.5 break-words text-sm text-white/75 sm:text-base">
                <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                {profile.business_name}
              </p>
            )}
          </div>
        </div>
        <p className="mt-6 flex items-center gap-2 text-sm text-white/80">
          <Lock className="h-4 w-4 shrink-0 text-[#19e06e]" aria-hidden="true" />
          Private page — only you and the Spearlance team can see this
        </p>
      </div>
    </header>
  );
}

function AppScreen({ profile, call, onProfile, onSignOut }: { profile: PortalProfile; call: Call; onProfile: (p: PortalProfile) => void; onSignOut: () => void }) {
  // The tab is component state only. The address is never changed: its fragment holds the link token.
  const [tab, setTab] = useState<TabKey>("overview");
  // The guided first visit, until the expert submits once or leaves it for the full page.
  const [leftWelcome, setLeftWelcome] = useState(false);
  const welcome = !profile.onboarding_submitted && !leftWelcome;
  const listRef = useRef<HTMLDivElement>(null);
  const images = profile.images ?? [];
  const main = images.find((i) => i.kind === "main") ?? null;
  const waitingBy: Partial<Record<TabKey, number>> = { approvals: waitingPitches(profile), knowledge: waitingKnowledge(profile) };

  // Keep the chosen tab in view when the strip scrolls sideways on a phone.
  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('[data-state="active"]');
    if (active && typeof active.scrollIntoView === "function") active.scrollIntoView({ inline: "center", block: "nearest", behavior: "auto" });
  }, [tab, welcome]);

  return (
    <div className="min-h-screen bg-[#f3f5f1]">
      <Header profile={profile} onSignOut={onSignOut} />
      {welcome ? (
        <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
          <Onboarding profile={profile} call={call} onProfile={onProfile} onSubmitted={(p) => { onProfile(p); setLeftWelcome(true); }} onLeave={() => setLeftWelcome(true)} />
        </div>
      ) : (
        <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)}>
          <div className="sticky top-0 z-20 border-b border-stone-200 bg-[#f3f5f1]/95 backdrop-blur">
            <div className="mx-auto max-w-4xl px-2 sm:px-6">
              <div ref={listRef} className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <TabsList aria-label="Your page" className="h-auto w-max min-w-full justify-start gap-0.5 rounded-none bg-transparent p-2 sm:justify-center">
                  {TAB_ORDER.map((key) => {
                    const Icon = TAB_ICONS[key];
                    return (
                      <TabsTrigger
                        key={key}
                        value={key}
                        className="h-11 shrink-0 gap-1.5 rounded-xl px-2.5 text-[0.875rem] text-stone-700 sm:px-2.5 hover:bg-stone-200/60 data-[state=active]:bg-[#0d1f16] data-[state=active]:text-white data-[state=active]:shadow-none focus-visible:ring-[#0a7d3b]"
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                        {TAB_LABELS[key]}
                        {(waitingBy[key] ?? 0) > 0 && (
                          <span className="rounded-full bg-[#19e06e] px-1.5 text-xs font-semibold text-[#0d1f16]">{waitingBy[key]}<span className="sr-only"> waiting</span></span>
                        )}
                      </TabsTrigger>
                    );
                  })}
                </TabsList>
              </div>
            </div>
          </div>
          <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
            <TabsContent value="overview" className="mt-0 focus-visible:ring-0"><Overview profile={profile} goTo={setTab} /></TabsContent>
            <TabsContent value="profile" className="mt-0 space-y-6 focus-visible:ring-0">
              <Panel title="Your photo" description="The main photo we use to introduce you.">
                <MainPhoto name={profile.expert.name} image={main} imageCount={images.length} call={call} onProfile={onProfile} />
              </Panel>
              <Panel title="About you" action={<ReviewBadge review={profile.expert.review === "confirmed" && profile.details.review === "confirmed" ? "confirmed" : "awaiting_review"} />}>
                <ProfileForm profile={profile} call={call} onProfile={onProfile} />
              </Panel>
            </TabsContent>
            <TabsContent value="photos" className="mt-0 focus-visible:ring-0">
              <Panel title="Photos" description="Photos of you, your team and your work. Add a caption so people know what they are looking at.">
                <Gallery profile={profile} call={call} onProfile={onProfile} />
              </Panel>
            </TabsContent>
            <TabsContent value="credentials" className="mt-0 space-y-6 focus-visible:ring-0">
              <Panel title="Credentials" description="Licences, certifications, awards and accreditations."><CredentialsList profile={profile} call={call} onProfile={onProfile} /></Panel>
              <Panel title="Memberships" description="Associations, chambers and partnerships."><MembershipsList profile={profile} call={call} onProfile={onProfile} /></Panel>
            </TabsContent>
            <TabsContent value="links" className="mt-0 space-y-6 focus-visible:ring-0">
              <Panel title="Profile links" description="Your public profiles, bios and listings."><LinksList profile={profile} call={call} onProfile={onProfile} /></Panel>
              <FeaturedIn profile={profile} />
            </TabsContent>
            <TabsContent value="approvals" className="mt-0 focus-visible:ring-0"><ApprovalsTab profile={profile} call={call} onProfile={onProfile} /></TabsContent>
            <TabsContent value="knowledge" className="mt-0 focus-visible:ring-0"><KnowledgeTab profile={profile} call={call} onProfile={onProfile} /></TabsContent>
          </div>
        </Tabs>
      )}
      <footer className="mx-auto max-w-3xl space-y-2 px-4 pb-12 text-sm leading-relaxed text-stone-600 sm:px-6">
        <p>Anyone who has both this link and your password can edit your profile, so please do not share them. If you think someone else has them, contact your Spearlance contact and they will replace them.</p>
        <p>What you change is saved as coming from you and is reviewed by Spearlance before it is used. For your security you will be asked for your password each visit.</p>
      </footer>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* The page                                                                                    */
/* ------------------------------------------------------------------------------------------ */

/** Tags that keep this page out of search results and referrers while it is open. */
function usePrivatePage() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Your expert page";
    const made: HTMLMetaElement[] = [];
    for (const [name, content] of [["referrer", "no-referrer"], ["robots", "noindex, nofollow, noarchive"]] as const) {
      const m = document.createElement("meta");
      m.name = name;
      m.content = content;
      document.head.appendChild(m);
      made.push(m);
    }
    return () => {
      made.forEach((m) => m.remove());
      document.title = previousTitle;
    };
  }, []);
}

const Loading = () => (
  <Frame><p className="text-center text-sm text-stone-600" role="status">One moment...</p></Frame>
);

export default function ExpertPortal() {
  usePrivatePage();
  // The link token comes from the address fragment, which a browser never sends to a server.
  // It is held in memory only (a ref): not in state that is logged, not in storage, not in a cookie.
  const tokenRef = useRef<string>("");
  const sessionRef = useRef<string>("");
  const [stage, setStage] = useState<Stage>("loading");
  const [profile, setProfile] = useState<PortalProfile | null>(null);

  useEffect(() => {
    const t = window.location.hash.replace(/^#/, "").trim();
    tokenRef.current = /^[A-Za-z0-9_-]{43,128}$/.test(t) ? t : "";
    if (!tokenRef.current) return setStage("gone");
    let live = true;
    portalCall<{ state: string }>("check", {}, tokenRef.current)
      .then((r) => live && setStage(r.state === "setup_required" ? "setup" : "signin"))
      .catch(() => live && setStage("gone"));
    return () => { live = false; };
  }, []);

  const loadProfile = useCallback(async (): Promise<boolean> => {
    try {
      const out = await portalCall<{ profile: PortalProfile }>("get_profile", {}, tokenRef.current, sessionRef.current);
      setProfile(out.profile);
      setStage("app");
      return true;
    } catch (e) {
      if (e instanceof PortalError && e.failure === "not_found") setStage("gone");
      else { sessionRef.current = ""; setStage("signin"); }
      return false;
    }
  }, []);

  const call: Call = useCallback(async (action, fields = {}) => {
    try {
      return await portalCall(action, fields, tokenRef.current, sessionRef.current) as never;
    } catch (e) {
      if (e instanceof PortalError && e.failure === "not_found") setStage("gone");
      if (e instanceof PortalError && e.failure === "signin_required") { sessionRef.current = ""; setProfile(null); setStage("signin"); }
      throw e;
    }
  }, []);

  const signedIn = async (s: PortalSession) => {
    if (!s.session) return setStage("gone");
    sessionRef.current = s.session;
    await loadProfile();
  };

  const signOut = async () => {
    try { await portalCall("sign_out", {}, tokenRef.current, sessionRef.current); } catch { /* the session ends anyway */ }
    sessionRef.current = "";
    setProfile(null);
    setStage("signin");
  };

  if (stage === "loading") return <Loading />;
  if (stage === "gone") return <GoneScreen />;
  if (stage === "setup" || stage === "signin") return <SignInScreen mode={stage} token={tokenRef.current} onDone={signedIn} />;
  if (!profile) return <Loading />;
  return <AppScreen profile={profile} call={call} onProfile={setProfile} onSignOut={signOut} />;
}
