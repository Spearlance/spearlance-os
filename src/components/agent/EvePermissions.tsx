import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Loader2, Lock, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  capabilities, initialMode, isDevelopmentProject, keys, modeNames, permissions, restricted,
  type Capability, type Changes, type Mode, type Permissions,
} from "@/lib/agentChat/permissions";
import type { AgentScope } from "@/lib/agentChat/store";
import { cn } from "@/lib/utils";

interface Props {
  view: AgentScope;
  label: string;
  shortcut?: boolean;
}

const primary = "bg-emerald-950 text-white hover:bg-emerald-900 dark:bg-emerald-200 dark:text-emerald-950 dark:hover:bg-emerald-300";

function PermissionRow({ rule, data, value, change }: {
  rule: Capability; data: Permissions; value: Mode | null; change: (value: Mode | null) => void;
}) {
  const agency = data.scope === "agency";
  const locked = !agency && data.defaults[rule] === "blocked";
  const inactive = restricted(rule) && !isDevelopmentProject();
  const [title, detail] = capabilities[rule];
  const current = locked ? "blocked" : value ?? data.defaults[rule];
  const selected = value ?? "inherit";
  return (
    <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs leading-5 text-muted-foreground">{detail}</p>
        {locked && value && !inactive && (
          <p className="mt-1 text-xs">Saved for this client · {modeNames[value]}. This setting resumes if the agency block ends.</p>
        )}
      </div>
      <div className="sm:w-52">
        {inactive || locked ? (
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium sm:justify-end">
            <Lock aria-hidden="true" className="h-3.5 w-3.5" />
            {inactive ? "Unavailable here" : "Blocked by agency"}
            {!inactive && value && <Button size="sm" variant="outline" aria-label={`Clear ${title} override`} onClick={() => change(null)}>Clear override</Button>}
          </div>
        ) : (
          <div className="relative">
            <span aria-hidden="true" className={cn("pointer-events-none absolute left-3 top-[18px] h-2 w-2 rounded-full",
              current === "automatic" ? "bg-emerald-600" : current === "ask" ? "bg-amber-500" : "bg-slate-500")} />
            <select aria-label={title} value={selected} onChange={e => change(e.target.value === "inherit" ? null : e.target.value as Mode)}
              className="h-11 w-full rounded-md border border-input bg-background pl-7 pr-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {!agency && <option value="inherit">Agency · {modeNames[data.defaults[rule]]}</option>}
              {!restricted(rule) && <option value="automatic">Automatic</option>}
              <option value="ask">Ask first</option>
              <option value="blocked">Blocked</option>
            </select>
            {agency && current !== initialMode(rule) && (
              <button type="button" className="mt-1 text-xs text-muted-foreground underline underline-offset-2"
                aria-label={`Reset ${title} to ${modeNames[initialMode(rule)]}`} onClick={() => change(null)}>
                Reset to {modeNames[initialMode(rule)]}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Settings({ view, label, shortcut }: Props) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState(view.scope);
  const [data, setData] = useState<Permissions | null>(null);
  const [changes, setChanges] = useState<Changes>({});
  const [stage, setStage] = useState<"edit" | "review" | "saving" | "discard" | "saved">("edit");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const currentRequest = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const agency = scope === "agency";
  const name = agency ? "Agency defaults" : label;
  const changed = keys.filter(key => key in changes);
  const dirty = changed.length > 0;
  const saving = stage === "saving";
  const reviewing = stage === "review" || saving;

  useEffect(() => {
    if (!open) return;
    const load = new AbortController();
    currentRequest.current = load;
    permissions({ userId: view.userId, scope }, load.signal).then(snapshot => {
      if (!load.signal.aborted) setData(snapshot);
    }).catch(() => {
      if (!load.signal.aborted) setError("Eve couldn’t verify these permissions. Check your access and try again.");
    });
    return () => load.abort();
  }, [view.userId, scope, reload, open]);

  useEffect(() => {
    if (stage === "review" || stage === "discard" || stage === "saved") heading.current?.focus();
  }, [stage]);

  function reset(target: string) {
    setScope(target);
    setData(null);
    setChanges({});
    setError("");
    setStage("edit");
  }

  function change(key: Capability, mode: Mode | null) {
    if (!data || reviewing) return;
    const next = { ...changes };
    const stored = agency ? data.defaults[key] : data.overrides[key] ?? null;
    if ((agency ? mode ?? initialMode(key) : mode) === stored) delete next[key];
    else next[key] = mode;
    setChanges(next);
    setStage("edit");
  }

  function value(key: Capability, preview = false) {
    if (preview && key in changes) return changes[key] ?? (agency ? initialMode(key) : null);
    return agency ? data!.defaults[key] : data!.overrides[key] ?? null;
  }

  function describe(key: Capability, preview = false) {
    const selected = value(key, preview);
    if (!selected) return "Agency · " + modeNames[data!.defaults[key]];
    return !agency && data!.defaults[key] === "blocked" ? modeNames[selected] + " (paused)" : modeNames[selected];
  }

  async function save() {
    const signal = currentRequest.current?.signal;
    if (!data || data.scope !== scope || stage !== "review" || !signal || signal.aborted || !dirty) return;
    setStage("saving");
    try {
      const saved = await permissions({ userId: view.userId, scope }, signal, { revision: data.revision, changes });
      if (signal.aborted) return;
      setData(saved);
      setStage("saved");
    } catch (e) {
      if (signal.aborted) return;
      setData(null);
      setError(e instanceof Error && e.message === "Conflict"
        ? "Permissions changed since you opened this panel. Reload and review the latest settings before editing."
        : "Eve couldn’t confirm the save. Reload to check the current settings before trying again.");
      setStage("edit");
    }
    setChanges({});
  }

  const toggle = (next: boolean) => {
    if (saving) return;
    if (!next && dirty && stage !== "discard") return setStage("discard");
    reset(view.scope);
    setOpen(next);
  };
  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className={cn("gap-2 text-muted-foreground", shortcut ? "ml-auto h-8 px-2" : "w-full justify-start")}>
          <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
          Permissions
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[96dvh] max-w-2xl flex-col gap-0 overflow-hidden p-0 sm:max-h-[88dvh]">
        <DialogHeader className="space-y-2 border-b px-5 py-4 pr-12 text-left">
          <DialogTitle className="flex items-center gap-2"><ShieldCheck aria-hidden="true" className="h-5 w-5" /> Eve permissions</DialogTitle>
          <DialogDescription className="break-words">{name}</DialogDescription>
        </DialogHeader>
        {!data ? (
          <div className="space-y-3 p-5 text-sm">
            {error ? <><p role="alert">{error}</p><Button variant="outline" onClick={() => { reset(scope); setReload(n => n + 1); }}>Reload settings</Button></>
              : <p role="status">Checking permissions…</p>}
          </div>
        ) : <>
          <div key={reviewing ? "review" : stage === "discard" ? "discard" : "edit"} className="min-h-0 overflow-y-auto px-5 py-4">
            {stage === "discard" ? (
              <h3 ref={heading} tabIndex={-1} className="break-words font-medium">Discard unsaved changes for {name}?</h3>
            ) : reviewing ? (
              <>
                <h3 ref={heading} tabIndex={-1} className="font-semibold">Review changes</h3>
                <p className="mt-1 text-sm text-muted-foreground">{agency
                  ? "This changes defaults across the agency. Blocking a tool pauses every client override. Removing a block restores those saved overrides."
                  : "These changes apply only to this client. Choosing Agency removes the override."}</p>
                <ul className="mt-3 divide-y text-sm">
                  {changed.map(key => <li key={key} className="py-3">
                    <p className="font-medium">{capabilities[key][0]}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <span className="text-muted-foreground">{describe(key)}</span>
                      <ArrowRight aria-label="to" className="h-4 w-4" />
                      <strong>{describe(key, true)}</strong>
                    </div>
                  </li>)}
                </ul>
              </>
            ) : (
              <>
                {stage === "saved" && <h3 role="status" ref={heading} tabIndex={-1} className="mb-3 flex gap-2 text-sm font-medium"><Check className="h-4 w-4" /> Permissions saved.</h3>}
                {view.scope !== "agency" && (
                  <div className="mb-3 flex rounded-lg bg-muted p-1" role="group" aria-label="Edit permissions for">
                    {[[view.scope, "This client"], ["agency", "Agency defaults"]].map(([target, title]) => (
                      <Button key={target} size="sm" variant="ghost" aria-pressed={target === scope} disabled={dirty && target !== scope}
                        className={cn("flex-1 px-2 text-xs", target === scope && "bg-background shadow-sm")}
                        onClick={() => { if (target !== scope) reset(target); }}>{title}</Button>
                    ))}
                  </div>
                )}
                <p className="text-sm">{agency
                  ? "Clients inherit these defaults. An agency block takes priority over any client override."
                  : "Choose Agency to follow the agency default. Any other choice sets an override for this client."}</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">These settings control tool calls. Eve can still reason and write in chat. Ask first pauses each call for approval.</p>
                <h3 className="mt-5 border-b pb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Research and drafting</h3>
                <div className="divide-y">
                  {keys.map((key) => <div key={key}>
                    {key === "duda_draft" && (
                      <div className="mt-4 border-b pb-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Development only</h3>
                        <p className="mt-1 text-xs text-muted-foreground">Requires a configured test account and separate approval for every change.</p>
                      </div>
                    )}
                    <PermissionRow rule={key} data={data} value={value(key, true)} change={mode => change(key, mode)} />
                  </div>)}
                </div>
                <div className="mt-2 rounded-lg bg-muted/60 p-3 text-xs leading-5">
                  <h3 className="flex items-center gap-1.5 font-semibold"><Lock className="h-3.5 w-3.5" /> Blocked in this version</h3>
                  <p className="mt-1">Publishing sites, blogs or Google Business Profile posts, sending email, sharing reports, submitting Featured.com pitches, paid Maps lookups, scheduling work, deleting records and changing permissions through Eve.</p>
                </div>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3">
            {stage === "discard" ? <>
              <Button variant="outline" onClick={() => setStage("edit")}>Keep editing</Button>
              <Button variant="destructive" onClick={() => toggle(false)}>Discard changes</Button>
            </> : reviewing ? <>
              <Button variant="outline" disabled={saving} onClick={() => setStage("edit")}>Back</Button>
              <Button className={primary} disabled={saving} onClick={save}>
                {saving && <Loader2 className="animate-spin" />}{saving ? "Saving…" : agency ? "Save agency defaults" : "Save client settings"}
              </Button>
            </> : <>
              <Button variant="ghost" disabled={!dirty} onClick={() => setChanges({})}>Undo changes</Button>
              <Button className={primary} disabled={!dirty} onClick={() => setStage("review")}>
                {dirty ? `Review ${changed.length} ${changed.length === 1 ? "change" : "changes"}` : "Review changes"}
              </Button>
            </>}
          </div>
        </>}
      </DialogContent>
    </Dialog>
  );
}

export function EvePermissions(props: Props) {
  return <Settings key={`${props.view.userId}:${props.view.scope}`} {...props} />;
}
