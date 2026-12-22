import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, LockKeyhole } from "lucide-react";
import { z } from "zod";
import { PulseLogo, PulseReportView } from "@/components/pulse/PulseReportView";
import { categories, sections, type PulseReport } from "@/lib/pulse/model";

type Kind = "request" | "report";
const requestSchema = z.object({ name: z.string(), question: z.string().trim().min(1).max(500), assignee: z.string().trim().min(1) });
type Question = z.infer<typeof requestSchema>;

// Reject incompatible snapshots before rendering and discard unknown fields.
const text = z.string(), number = z.number();
const state = z.enum(["verified", "ai_verified", "unverified"]);
const graph = z.object({
  rootId: text.nullable(),
  nodes: z.object({ id: text, kind: text, subtype: text.nullable(), label: text, state, url: text.nullable() }).array(),
  edges: z.object({ source: text, target: text, relation: text, state }).array(),
  totals: z.object({ backlinks: number, referringDomains: number, reviews: number,
    averageRating: number.nullable(), competitorListings: number }),
});
const reportSchema = z.object({
  name: text, asOf: text, sections: z.enum(sections).array(),
  feed: z.object({ category: z.enum(categories), body: text, date: text, assignee: text.optional() }).array(),
  data: z.object({
    questions: z.object({ question: text, stage: text, page: text.optional(),
      coverage: z.enum(["unknown", "unanswered", "partial", "adequate", "needs_review"]) }).array(),
    graph: graph.optional(),
    authority: z.object({ group: text, name: text, verified: z.boolean(), url: text.optional() }).array(),
    ranks: z.object({ keyword: text, location: text, channel: z.enum(["Maps", "Search"]), date: text,
      current: number, previous: number.optional(), previousDate: text.optional(), points: number.optional(),
      grid: z.object({ rows: number.int().min(1).max(15), cols: number.int().min(1).max(15),
        cells: z.array(z.tuple([number.min(-85).max(85), number.min(-180).max(180), number.int().positive().nullable()])).max(225)
      }).optional() }).array(),
    experts: z.object({ name: text, role: text.optional(), features: number }).array(),
    opportunities: z.object({ title: text, outlet: text.optional(), deadline: text.optional() }).array(),
    metrics: z.object({ label: text, period: text, value: number, previous: number.optional() }).array(),
    ai: z.object({ checks: number, mentions: number, period: text }).optional(),
  }),
});

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}
const readToken = () => window.location.hash.slice(1);

// Only the anonymous gateway key is used, even for a signed-in staff member.
// Keep link credentials in memory and the POST body, away from referrers and logs.
async function rpc(operation: "pulse_open" | "pulse_answer", body: Record<string, string>, signal: AbortSignal): Promise<unknown> {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error();
  const response = await fetch(`${url}/rest/v1/rpc/${operation}`, {
    method: "POST", signal, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error();
  return response.json();
}

function Frame({ children }: { children: ReactNode }) {
  return <main className="pl-frame px-4 py-6 sm:py-16">
    <div className="mx-auto max-w-xl">
      <div className="mb-6"><PulseLogo /></div>
      <section className="pl-panel space-y-4 p-5 sm:p-8">
        {children}
      </section>
    </div>
  </main>;
}

function Unavailable() {
  return <Frame>
    <h1 className="text-xl font-semibold">This link is unavailable</h1>
    <p className="text-slate-600">Check that you opened the full link. If you still need access, ask your Spearlance contact for a new one.</p>
  </Frame>;
}

export function Reply({ token, request, simulate, cancel }: { token: string; request: Question; cancel?: () => void; simulate?: (answer: string) => void }) {
  const [answer, setAnswer] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error" | "gone">("idle");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current || !answer.trim() || answer.length > 4000) return;
    if (simulate) { simulate(answer.trim()); return; }
    if (token !== readToken()) return;
    const controller = new AbortController();
    pending.current = controller;
    setStatus("saving");
    try {
      const result = await rpc("pulse_answer", { _token: token, _answer: answer.trim() }, controller.signal);
      if (!controller.signal.aborted && token === readToken()) {
        setStatus(result === true ? "saved" : result === false ? "gone" : "error");
        if (typeof result === "boolean") setAnswer("");
      }
    } catch {
      if (!controller.signal.aborted) setStatus("error");
    } finally {
      pending.current = null;
    }
  }

  if (status === "gone") return <Unavailable />;
  if (status === "saved") return <Frame>
    <h1 role="status" className="text-xl font-semibold">Thanks, we received your answer.</h1>
    <p className="text-slate-600">Our team will review it. You can close this page.</p>
  </Frame>;
  return <Frame>
    {cancel && <button type="button" onClick={cancel} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-[#086441]">
      <ArrowLeft size={17} aria-hidden />Back to Pulse
    </button>}
    <div className="flex items-center gap-2 text-sm font-medium text-emerald-800">
      <LockKeyhole size={16} aria-hidden />{request.name}
    </div>
    {request.assignee && <p className="text-sm text-slate-600">For {request.assignee}</p>}
    <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{request.question}</h1>
    <form onSubmit={submit} className="space-y-4" autoComplete="off">
      <div>
        <div className="mb-2 flex items-center justify-between text-sm">
          <label htmlFor="pulse-reply" className="font-medium">Your answer</label>
          <span className="tabular-nums text-slate-500">{answer.length} / 4000</span>
        </div>
        <textarea id="pulse-reply" aria-describedby="pulse-privacy" rows={6} maxLength={4000} required
          autoComplete="off" spellCheck={false} readOnly={status === "saving"}
          placeholder="Type your answer here…" className="block w-full resize-y rounded-xl border border-slate-300 bg-white p-3 text-base focus-visible:ring-2 focus-visible:ring-emerald-700"
          value={answer} onChange={e => setAnswer(e.target.value)} />
        <p id="pulse-privacy" className="mt-2 text-sm text-slate-600">{simulate ? "Use a sample answer. Nothing will be saved or sent." : "Please leave out patient information. You can submit this answer only once."}</p>
      </div>
      {status === "error" && <p role="alert" className="text-sm text-red-700">We couldn’t confirm that your answer was saved. Please try again.</p>}
      <button type="submit" disabled={status === "saving" || !answer.trim() || answer.length > 4000}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#076748] px-4 py-3 font-medium text-white hover:bg-emerald-800 disabled:opacity-50">
        {status === "saving" ? "Saving…" : simulate && cancel ? "Finish demo reply" : simulate ? "Simulate reply" : "Submit for review"}<ArrowRight size={16} aria-hidden />
      </button>
    </form>
  </Frame>;
}

type State = { status: "loading" | "error" | "gone" } | { status: "request"; request: Question } | { status: "report"; report: PulseReport };

function OpenLink({ kind, token }: { kind: Kind; token: string }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    rpc("pulse_open", { _token: token, _kind: kind }, controller.signal).then(payload => {
      if (controller.signal.aborted || token !== readToken()) return;
      if (kind === "request") {
        const request = requestSchema.safeParse(payload);
        setState(request.success ? { status: "request", request: request.data } : { status: "gone" });
      } else {
        const report = reportSchema.safeParse(payload);
        setState(report.success ? { status: "report", report: report.data as PulseReport } : { status: "gone" });
      }
    }).catch(() => { if (!controller.signal.aborted) setState({ status: "error" }); });
    return () => controller.abort();
  }, [kind, token, attempt]);

  if (state.status === "report") return <PulseReportView report={state.report} />;
  if (state.status === "request") return <Reply token={token} request={state.request} />;
  if (state.status === "gone") return <Unavailable />;
  if (state.status === "error") return <Frame>
    <p role="alert">We couldn’t load this page. Check your connection and try again.</p>
    <button type="button" className="min-h-11 font-medium text-emerald-800 underline"
      onClick={() => { setState({ status: "loading" }); setAttempt(attempt + 1); }}>Try again</button>
  </Frame>;
  return <Frame><p role="status">Opening Pulse…</p></Frame>;
}

export default function PulseLink({ kind }: { kind: Kind }) {
  const token = useSyncExternalStore(subscribe, readToken);
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    // Back/forward cache can restore a document after its token was revoked.
    const restore = (event: PageTransitionEvent) => { if (event.persisted) setVisit(n => n + 1); };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);
  if (!/^[a-f0-9]{64}$/.test(token)) return <Unavailable />;
  // A new link unmounts the entire previous form and cancels outstanding lookups.
  return <OpenLink key={kind + token + visit} token={token} kind={kind} />;
}
