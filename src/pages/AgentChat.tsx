import { type ReactNode, type FormEvent, type KeyboardEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowUp,
  Brain,
  Check,
  Copy,
  Loader2,
  Lock,
  MessageSquarePlus,
  PanelLeft,
  Square,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { useClient } from "@/contexts/ClientContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ArticleMarkdown } from "@/components/support-docs/ArticleMarkdown";
import { useAgentChat } from "@/hooks/useAgentChat";
import { needsApproval, type ChatItem } from "@/lib/agentChat/conversation";
import {
  type AgentScope, type ChatTabs, type ChatThread, type SavedConversation, type ScopeTab,
  rememberSession, restoreConversations, titleFrom,
} from "@/lib/agentChat/store";
import { listMyConversations } from "@/lib/agentChat/memory";
import { PreviousChats } from "@/components/agent/PreviousChats";
import { ResumeEve } from "@/components/agent/ResumeEve";
import { EvePermissions } from "@/components/agent/EvePermissions";
import { AgentMemoryDialog } from "@/components/agent/AgentMemoryDialog";
import { cn } from "@/lib/utils";

interface ChatLayout {
  tabs?: ChatTabs;
  compact?: boolean;
  controls?: ReactNode;
  onPending?: (pending: boolean) => void;
}

const CLIENT_SUGGESTIONS = [
  "What should we work on next? Show the evidence and its date.",
  "What’s already in progress for this client?",
  "Which page would you improve first and how would we measure the result?",
  "Which buyer questions are still unanswered?",
  "Help me build an offer for this client.",
];
const AGENCY_SUGGESTIONS = [
  "Which clients can you see, and which modules are active for each?",
  "Which clients have overdue tasks? Group them by account.",
  "What can you do, and what are you not allowed to do?",
];

// --- Message parts -----------------------------------------------------------

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable: nothing to do.
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? "Copied" : "Copy reply"}
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

function ThinkingDots() {
  return (
    <div className="flex items-center gap-1 py-2" role="status" aria-label="The agent is working">
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground/60"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </div>
  );
}

function Item({ item, onAnswer, disabled }: { item: ChatItem; onAnswer: (interactionId: string, optionId: string) => void; disabled: boolean }) {
  switch (item.kind) {
    case "user":
      return (
        <div className="flex justify-end">
          <div
            className={cn(
              "max-w-[85%] whitespace-pre-wrap break-words rounded-3xl bg-muted px-4 py-2.5 text-sm leading-relaxed",
              item.state === "sending" && "opacity-70",
              item.state === "failed" && "border border-destructive/50",
            )}
          >
            {item.text}
          </div>
        </div>
      );

    case "assistant":
      return (
        <div className="group">
          <ArticleMarkdown content={item.text} className="prose-sm dark:prose-invert prose-p:leading-relaxed prose-pre:my-0" />
          {item.done && item.text && (
            <div className="mt-1 h-7">
              <CopyButton text={item.text} />
            </div>
          )}
        </div>
      );

    case "tool":
      return (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {item.status === "running" && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />}
          {item.status === "completed" && <Wrench className="h-3.5 w-3.5 shrink-0" />}
          {item.status === "failed" && <X className="h-3.5 w-3.5 shrink-0 text-destructive" />}
          {item.status === "stopped" && <Square className="h-3 w-3 shrink-0" />}
          <span className="truncate">
            {item.label}
            {item.status === "failed" && " (failed)"}
            {item.status === "stopped" && " (stopped)"}
          </span>
        </div>
      );

    case "prompt": {
      const open = !item.outcome;
      const submitted = item.answering || !!item.responseId;
      return (
        <Card className={cn("border-primary/40", item.approval && "bg-primary/5")}>
          <CardContent className="space-y-3 p-4">
            {item.approval && (
              <p className="flex items-center gap-2 text-sm font-semibold">
                <Lock className="h-4 w-4" aria-hidden="true" />
                {open ? "Approval required" : "Approval request"}
              </p>
            )}
            {item.title && <p className="break-words text-sm font-semibold">{item.title}</p>}
            <p className="whitespace-pre-wrap break-words text-sm">{item.prompt}</p>
            {open && item.options.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {item.options.map((option) => (
                  <Button
                    key={option.id}
                    size="sm"
                    variant={(item.approval ? option.id === "approve" : option.style === "primary") ? "default" : "outline"}
                    disabled={disabled || submitted}
                    title={option.description}
                    onClick={() => onAnswer(item.id, option.id)}
                  >
                    {item.approval ? (option.id === "approve" ? "Approve once" : "Reject") : option.label}
                  </Button>
                ))}
                {submitted && <Loader2 className="h-4 w-4 animate-spin self-center text-muted-foreground" aria-label="Waiting for confirmation" />}
              </div>
            )}
            {!open && (
              <p className="text-xs text-muted-foreground">
                {item.outcome === "accepted" ? (item.approval ? "Approved once. Check the result separately." : "Answered.")
                  : item.outcome === "declined" ? (item.approval ? "Rejected. This action will not run." : "Declined.")
                  : "No longer waiting for an answer."}
              </p>
            )}
          </CardContent>
        </Card>
      );
    }

    case "notice":
      return item.tone === "error" ? (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <span>{item.text}</span>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{item.text}</p>
      );
  }
}

// --- Composer ----------------------------------------------------------------

interface ComposerProps {
  thread: ChatThread;
  hideDraft?: boolean;
  working: boolean;
  disabled: boolean;
  placeholder: string;
  onSend: (text: string) => void;
  onStop: () => void;
}

function Composer({ thread, hideDraft, working, disabled, placeholder, onSend, onStop }: ComposerProps) {
  const [value, setValue] = useState(thread.draft);
  const change = (text: string) => {
    thread.draft = text;
    setValue(text);
  };
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value, hideDraft]);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  const canSend = !working && !disabled && value.trim().length > 0;
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!canSend) return;
    onSend(value);
    change("");
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <form
      onSubmit={submit}
      className="flex items-end gap-2 rounded-3xl border border-border bg-card p-2 pl-4 shadow-sm transition-shadow focus-within:border-primary/50 focus-within:shadow-md"
    >
      <textarea
        ref={ref}
        rows={1}
        value={hideDraft ? "" : value}
        disabled={disabled}
        onChange={(e) => change(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label="Message the agent"
        className="min-w-0 max-h-[200px] flex-1 resize-none bg-transparent py-2 text-sm leading-relaxed outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
      />
      {working ? (
        <Button type="button" size="icon" variant="secondary" className="h-9 w-9 shrink-0 rounded-full" onClick={onStop} aria-label="Stop">
          <Square className="h-3.5 w-3.5 fill-current" />
        </Button>
      ) : (
        <Button type="submit" size="icon" className="h-9 w-9 shrink-0 rounded-full" disabled={!canSend} aria-label="Send">
          <ArrowUp className="h-4 w-4" />
        </Button>
      )}
    </form>
  );
}

// --- One conversation ----------------------------------------------------------

interface ChatViewProps extends ChatLayout {
  view: AgentScope;
  thread: ChatThread;
  onContinue: (draft: string) => void;
  initialSessionId: string | null;
  onSessionCreated: (sessionId: string, firstMessage: string, detached: boolean) => void;
  onActivity: (sessionId: string) => void;
}

function ChatView({ view, thread, initialSessionId, onSessionCreated, onActivity, onContinue, compact, onPending }: ChatViewProps) {
  const chat = useAgentChat({ view, thread, initialSessionId, onSessionCreated, onActivity });
  const approvalOpen = needsApproval(chat.items);
  const answering = chat.items.some(item => item.kind === "prompt" && item.answering && !item.outcome);
  const pending = !chat.ended && (chat.sending || chat.working || answering);
  useLayoutEffect(() => {
    onPending?.(pending);
    return () => onPending?.(false);
  }, [pending, onPending]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  // Stay at the bottom while new text arrives, unless the reader has scrolled up.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && pinnedRef.current) el.scrollTop = el.scrollHeight;
  }, [chat.items, chat.working, compact]);

  const send = (text: string) => {
    pinnedRef.current = true;
    void chat.send(text);
  };

  const last = chat.items[chat.items.length - 1];
  const streamingText = last?.kind === "assistant" && !last.done;
  const empty = chat.items.length === 0 && !chat.loadingHistory && !chat.ended && !chat.working;
  // Production reads real client records; every other environment reads the synthetic Dev clients.
  const onProduction = (import.meta.env.VITE_SUPABASE_URL ?? "").includes("chikljxwgiskyjsnjelf") || (import.meta.env.VITE_SUPABASE_URL ?? "").includes("app.os.spearlance.com");
  const footnote = onProduction
    ? "Eve reads live client records. Check anything important."
    : "Test environment · Check Eve’s answers before acting.";

  if (empty) {
    return (
      <div className="flex h-full flex-col items-center overflow-y-auto px-4 py-6">
        <div className="my-auto w-full max-w-2xl space-y-6">
          <h2 className={cn("text-center font-semibold tracking-tight", compact ? "text-xl" : "text-3xl")}>What can I help with?</h2>
          <Composer thread={thread} working={false} disabled={false} placeholder="Ask Eve" onSend={send} onStop={chat.stop} />
          <div className={cn("grid gap-2", !compact && "sm:grid-cols-2")}>
            {(view.scope === "agency" ? AGENCY_SUGGESTIONS : CLIENT_SUGGESTIONS).map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => send(suggestion)}
                className="rounded-xl border border-border px-3 py-2.5 text-left text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {suggestion}
              </button>
            ))}
          </div>
          <p className="text-center text-xs text-muted-foreground">{footnote}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-8" aria-live="polite">
          {chat.loadingHistory && chat.items.length === 0 && (
            <div className="flex justify-center py-16" aria-busy="true">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          )}
          {chat.items.map((item) => (
            <Item key={`${item.kind}:${item.id}`} item={item} onAnswer={chat.answer}
              disabled={chat.loadingHistory || pending || chat.ended} />
          ))}
          {chat.expired && chat.sessionId && (
            <ResumeEve key={chat.sessionId} view={view} sessionId={chat.sessionId} onContinue={onContinue}
              hasTranscript={chat.items.some(i => i.kind === "user" || i.kind === "assistant")} />
          )}
          {chat.working && !streamingText && <ThinkingDots />}
          {chat.backgroundWork && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Still working in the background. The result will appear here.
            </p>
          )}
        </div>
      </div>
      <div className="mx-auto w-full max-w-3xl px-4 pb-4">
        <Composer
          thread={thread}
          hideDraft={chat.loadingHistory || (chat.ended && !chat.expired)}
          working={chat.working}
          disabled={chat.sending || answering || chat.ended || chat.loadingHistory || approvalOpen}
          placeholder={chat.expired ? "This conversation has ended." : chat.ended ? "Conversation unavailable"
            : approvalOpen ? "Use the approval buttons above" : "Reply to Eve"}
          onSend={send}
          onStop={chat.stop}
        />
        <p className="mt-2 text-center text-xs text-muted-foreground">{footnote}</p>
      </div>
    </div>
  );
}

// --- Page ----------------------------------------------------------------------

function Workspace({ view, label, compact, onPending, tabs }: ChatLayout & { view: AgentScope; label: string; tabs: ChatTabs }) {
  const [tab] = useState<ScopeTab>(() => tabs.get(view.scope) ?? { saved: new Map() });
  const [conversations, setConversations] = useState<SavedConversation[]>([]);
  const [listFailed, setListFailed] = useState(false);
  // Accepting the first send updates the thread without remounting it.
  const [active, setActive] = useState<{ viewKey: number; initialSessionId: string | null; thread: ChatThread } | null>(null);
  const [listOpen, setListOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const counter = useRef(0);
  const sidebar = !compact && listOpen;

  const select = useCallback((thread: ChatThread) => {
    tab.current = thread;
    if (thread.sessionId) tab.saved.set(thread.sessionId, thread);
    rememberSession(view, thread.sessionId);
    setMobileOpen(false);
    setActive({ viewKey: ++counter.current, initialSessionId: thread.sessionId, thread });
  }, [tab, view]);

  useEffect(() => {
    let cancelled = false;
    const restore = async () => {
      // If Eve is accepting a message, wait for its ID before checking which
      // sessions are still authorized. Switching tabs never re-sends a POST.
      if (tab.current?.pending) await tab.current.pending;
      if (cancelled) return;
      const rows = await listMyConversations(view.scope);
      if (cancelled) return;
      const { conversations, sessionId } = restoreConversations(view, rows, tab.current?.sessionId);
      const authorized = new Set(conversations.map(c => c.sessionId));
      for (const id of tab.saved.keys()) if (!authorized.has(id)) tab.saved.delete(id);
      tabs.set(view.scope, tab);
      setConversations(conversations);
      select(tab.current?.sessionId === sessionId ? tab.current : { sessionId, draft: "" });
    };
    void restore().catch(() => {
      if (cancelled) return;
      tabs.delete(view.scope);
      rememberSession(view, null);
      setListFailed(true);
    });
    return () => { cancelled = true; };
  }, [select, tab, tabs, view]);

  const newChat = () => {
    select({ sessionId: null, draft: tab.newDraft ?? "" });
    tab.newDraft = undefined;
  };
  const onContinue = (draft: string) => select({ sessionId: null, draft });
  const open = (sessionId: string) => {
    if (sessionId === active?.thread.sessionId) return setMobileOpen(false);
    if (active?.thread.sessionId === null) tab.newDraft = active.thread.draft;
    select(tab.saved.get(sessionId) ?? { sessionId, draft: "" });
  };

  const remove = (sessionId: string) => {
    tab.saved.delete(sessionId);
    setConversations((list) => list.filter((item) => item.sessionId !== sessionId));
    setMobileOpen(false);
    if (sessionId === active?.thread.sessionId) newChat();
  };

  const onSessionCreated = useCallback(
    (sessionId: string, firstMessage: string, detached: boolean) => {
      // Another client may now be visible. Record the ID for refresh only if
      // this admin still owns the dock and hasn't switched threads here.
      if (tabs.get(view.scope) !== tab || tab.current !== active?.thread || tab.current?.sessionId !== sessionId) return;
      tab.saved.set(sessionId, tab.current);
      rememberSession(view, sessionId);
      if (detached) return;
      setConversations((list) => [{ sessionId, title: titleFrom(firstMessage) }, ...list]);
    },
    [active, tab, tabs, view],
  );

  const onActivity = useCallback((sessionId: string) => {
    setConversations((list) => [...list.filter((c) => c.sessionId === sessionId), ...list.filter((c) => c.sessionId !== sessionId)]);
  }, []);

  if (!active && !listFailed) return <p role="status" className="p-4">Checking conversations…</p>;
  if (!active) return <p role="alert" className="p-4">Eve couldn’t verify access. Check the selected account, Eve’s assignment and active modules, then reload.</p>;

  return (
    <div className="flex min-h-0 flex-1 bg-background">
      {(sidebar || mobileOpen) && (
        <aside className={cn("shrink-0 flex-col border-r border-border bg-card/50", mobileOpen ? "flex w-full" : "hidden", !compact && (sidebar ? "md:flex md:w-64" : "md:hidden"))}>
          <Button className={cn("self-end", !compact && "md:hidden")} size="sm" variant="ghost" onClick={() => setMobileOpen(false)}>Back to chat</Button>
          <div className="p-3">
            <Button variant="outline" className="w-full justify-start gap-2" onClick={newChat}>
              <MessageSquarePlus className="h-4 w-4" />
              New chat
            </Button>
          </div>
          <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3" aria-label="Past conversations">
            {conversations.length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground">Your conversations will be listed here.</p>}
            {conversations.map((c) => (
              <div
                key={c.sessionId}
                className={cn(
                  "group flex items-center rounded-lg text-sm hover:bg-muted",
                  c.sessionId === active.thread.sessionId && "bg-muted font-medium",
                )}
              >
                <button type="button" onClick={() => open(c.sessionId)} className="min-w-0 flex-1 truncate px-2.5 py-2 text-left" title={c.title}>
                  {c.title}
                </button>
                <button
                  type="button"
                  onClick={() => remove(c.sessionId)}
                  aria-label={`Remove "${c.title}" from this list`}
                  className="mr-1 rounded p-1 text-muted-foreground opacity-0 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </nav>
          <div className="border-t border-border p-2">
            <PreviousChats view={view} />
            <Button variant="ghost" size="sm" className="w-full justify-start gap-2 text-muted-foreground" onClick={() => setMemoryOpen(true)}>
              <Brain className="h-4 w-4" />
              Memory
            </Button>
            <EvePermissions view={view} label={label} />
          </div>
        </aside>
      )}
      <section className={cn("relative min-w-0 flex-1 flex-col", mobileOpen ? "hidden" : "flex", !compact && "md:flex")}>
        <div className="flex shrink-0 gap-1 px-2 pt-1">
          <Button variant="ghost" size="icon" className={cn("h-8 w-8", !compact && "md:hidden")} onClick={() => setMobileOpen(true)} aria-label="Open chat history">
            <PanelLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={cn("hidden h-8 w-8", !compact && "md:inline-flex")}
            onClick={() => setListOpen((v) => !v)}
            aria-label={listOpen ? "Hide conversations" : "Show conversations"}
          >
            <PanelLeft className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" className={cn("h-8 w-8", sidebar && "md:hidden")} onClick={newChat} aria-label="New chat">
            <MessageSquarePlus className="h-4 w-4" />
          </Button>
          {!mobileOpen && !sidebar && <EvePermissions view={view} label={label} shortcut />}
        </div>
        <AgentMemoryDialog view={view} label={label} open={memoryOpen} onOpenChange={setMemoryOpen} />
        <div className="min-h-0 flex-1">
          <ChatView compact={compact} onPending={onPending} view={view} key={active.viewKey} thread={active.thread}
            initialSessionId={active.initialSessionId} onSessionCreated={onSessionCreated} onActivity={onActivity} onContinue={onContinue} />
        </div>
      </section>
    </div>
  );
}

/** Keyed by person and selection so switching accounts also exits agency mode. */
function ScopePicker({ userId, compact, onPending, controls, tabs }: ChatLayout & { userId: string; tabs: ChatTabs }) {
  const { selectedClient, selectionConfirmed, setSelectedClient } = useClient();
  const [agency, setAgency] = useState(false);
  const scope = agency ? "agency" : selectionConfirmed ? selectedClient?.id : null;
  const label = agency ? "Agency-wide" : selectedClient?.name ?? "";
  const view = useMemo(() => scope ? { scope, userId } : null, [scope, userId]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-center gap-1.5 border-b px-3 py-2">
        <div className="min-w-0 flex-1">
          <span className="text-xs font-medium text-muted-foreground">{agency ? "Eve · Read only" : "Eve"}</span>
          <strong aria-live="polite" className="block break-words text-sm">
            {view ? label : "Select an account"}
          </strong>
        </div>
        <Button size="sm" variant="outline" className="shrink-0 px-2 text-xs" onClick={() => setAgency((v) => !v)}>
          {agency ? "Back to client" : "Agency-wide chat"}
        </Button>
        {controls}
      </header>
      {view ? (
        <Workspace key={view.scope} tabs={tabs} view={view} label={label} compact={compact} onPending={onPending} />
      ) : (
        <div className="m-auto space-y-3 p-6 text-center">
          <p>Choose an account in the sidebar or open an agency-wide chat.</p>
          {selectedClient && <Button onClick={() => setSelectedClient(selectedClient)}>Use {selectedClient.name}</Button>}
        </div>
      )}
    </div>
  );
}

export default function AgentChat(layout: ChatLayout = {}) {
  const { userId, isAdmin, selectedClient, loading, selectionConfirmed } = useClient();
  const tabs = useMemo<ChatTabs>(() => userId && isAdmin && !loading && layout.tabs ? layout.tabs : new Map(),
    [layout.tabs, userId, isAdmin, loading]);
  useLayoutEffect(() => {
    if (!layout.tabs) return () => tabs.clear();
  }, [layout.tabs, tabs]);

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center" aria-busy="true">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!userId) return <p role="alert">Eve couldn’t verify your account. Reload to retry.</p>;

  // Mirrors what the relay enforces: admins only.
  if (!isAdmin) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center p-8">
        <Card className="w-full max-w-md">
          <CardContent className="space-y-4 pt-6 text-center">
            <Lock className="mx-auto h-8 w-8 text-muted-foreground" />
            <h1 className="text-xl font-semibold">Page not available</h1>
            <p className="text-sm text-muted-foreground">This area is not available for your account.</p>
            <Button asChild variant="outline">
              <Link to="/">Back to Home</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <ScopePicker {...layout} tabs={tabs} key={`${userId}:${selectedClient?.id}:${selectionConfirmed}`} userId={userId} />;
}
