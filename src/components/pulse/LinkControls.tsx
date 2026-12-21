import { useState } from "react";
import { Copy, Link2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { issueRequest, loadAccess, revoke, saveReport, type Access } from "@/lib/pulse/store";
import { needsReply, type Draft, type PulseReport } from "@/lib/pulse/model";

type Props = { client: string; report: PulseReport; drafts: Draft[]; links: Access[];
  setLinks: (links: Access[]) => void; blocked: boolean; unavailable: string[] };

export function LinkControls({ client, report, drafts, links, setLinks, blocked, unavailable }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [url, setUrl] = useState("");
  const active = links.find(link => link.kind === "report");
  const requests = drafts.filter(d => d.approved && needsReply(d));
  const canPublish = !!client && !blocked && !busy && !unavailable.length && !!(report.feed.length || report.sections.length);
  async function run(action?: () => Promise<string | null | void>) {
    setBusy(true);
    setMessage("");
    let completed = false;
    try {
      const link = await action?.();
      completed = true;
      if (action) setUrl(link || "");
      setLinks(await loadAccess(client));
      setMessage(action ? "Saved. No message was sent." : "Replies refreshed.");
    } catch {
      setMessage(completed || !action ? "Refresh the list before making any more changes." : "Couldn’t confirm that change. Refresh the list to check the link status.");
    } finally { setBusy(false); }
  }
  function publish(rotate = false) {
    const action = rotate ? "Replace the link and invalidate the previous one?" : active ? "Update the report for everyone with this link?" : "Create a read-only link for anyone who has it?";
    if (window.confirm(action + " This shares all selected sections, including their underlying records, and approved updates. No notification will be sent.")) {
      void run(() => saveReport(client, report, active?.id, rotate));
    }
  }
  function disable(link: Access) {
    if (window.confirm("Disable this link immediately?")) void run(() => revoke(client, link.id));
  }
  function create(d: Draft) {
    if (window.confirm("Create a single-use reply link for " + d.assignee + "? Anyone with this link can submit one answer. It expires in seven days.")) {
      void run(() => issueRequest(client, report.name, d.id, d.body, d.assignee));
    }
  }
  const box = "space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-900";
  return <div className="space-y-4">
    {!client && <p className="rounded-lg bg-slate-100 p-4 text-sm">Sample mode. Simulated replies stay on this page. Only admins can create access links.</p>}
    {blocked && <p className="text-sm">Save changes before creating or updating links.</p>}
    <div aria-live="polite" className="space-y-2">
      {message && <p className="text-sm">{message}</p>}
      {url && <div className={box}>
        <p>Copy this private link now. It’s only shown once.</p>
        <div className="flex gap-2"><input readOnly aria-label="New access link" className="w-full min-w-0 rounded-md border bg-slate-50 px-2" value={url} onFocus={e => e.target.select()} />
          <Button variant="outline" onClick={async () => {
            try { await navigator.clipboard.writeText(url); setMessage("Copied."); } catch { setMessage("Select the link to copy it manually."); }
          }}><Copy size={15} className="mr-2" />Copy</Button></div>
      </div>}
    </div>
    <section className={box}>
      <h2 className="flex items-center gap-2 text-base font-semibold"><Link2 size={18} />Client report</h2>
      <p>{active ? "An unlisted link is active." : "Sharing is off."} Anyone with a report link can view its last approved snapshot without signing in. Changes stay private until you update that snapshot.</p>
      <p className="text-slate-600">{report.feed.length} approved items · {report.sections.join(", ") || "Feed only"}</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={!canPublish} onClick={() => publish()} className="bg-slate-950 text-white hover:bg-slate-800">{active ? "Refresh snapshot" : "Create report link"}</Button>
        {active && <><Button disabled={!canPublish} variant="outline" onClick={() => publish(true)}>Replace link</Button>
          <Button variant="outline" disabled={busy} onClick={() => disable(active)}>Revoke</Button></>}
      </div>
    </section>
    <section className={box}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-semibold"><ShieldCheck size={18} />Private requests</h2>
        <Button variant="outline" disabled={!client || busy} onClick={() => run()}>Refresh replies</Button>
      </div>
      <p className="text-slate-600">One link per question. Replies stay here for staff review. Removing an item from the report leaves its private link active until you revoke it or it expires.</p>
      {!requests.length && <p>Approve a question or opportunity to prepare a private request.</p>}
      {requests.map(d => {
        const existing = links.find(l => l.draft === d.id && (l.answer || Date.parse(l.expires_at) > Date.now()));
        return <div key={d.id} className="space-y-2 border-t pt-3">
          <p>{d.body}</p><p className="text-xs text-slate-600">{d.assignee || "Assign a recipient in Review before creating a request."}</p>
          {existing ? <p className="font-medium text-emerald-700">{existing.answer ? "Reply received" : "Private link active"}</p> :
            <Button variant="outline" disabled={!client || !d.assignee || busy || blocked} onClick={() => create(d)}>Create reply link</Button>}
        </div>;
      })}
      {links.filter(l => l.kind === "request").map(l => <div key={l.id} className="space-y-2 rounded-lg bg-slate-50 p-4 [overflow-wrap:anywhere]">
        <p className="font-medium">{l.assignee} · {l.question}</p>
        {l.answer ? <><p className="text-xs font-semibold text-emerald-700">Private reply · Needs review</p><p className="whitespace-pre-wrap">{l.answer}</p></> :
          Date.parse(l.expires_at) <= Date.now() ? <p>Expired</p> :
            <div className="flex flex-wrap items-center justify-between gap-2">Expires {new Date(l.expires_at).toLocaleString()}<Button variant="outline" disabled={busy} onClick={() => disable(l)}>Revoke request</Button></div>}
      </div>)}
    </section>
  </div>;
}
