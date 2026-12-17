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
import type { ChatItem } from "@/lib/agentChat/conversation";
import { type AgentScope, type SavedConversation, rememberSession, restoreConversations, titleFrom } from "@/lib/agentChat/store";
import { listMyConversations } from "@/lib/agentChat/memory";
import { PreviousChats } from "@/components/agent/PreviousChats";
import { AgentMemoryDialog } from "@/components/agent/AgentMemoryDialog";
import { cn } from "@/lib/utils";

interface ChatLayout {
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

function Item({ item, onAnswer }: { item: ChatItem; onAnswer: (interactionId: string, optionId: string) => void }) {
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
      return (
        <Card className="border-primary/40">
          <CardContent className="space-y-3 p-4">
            {item.title && <p className="text-sm font-semibold">{item.title}</p>}
            <p className="whitespace-pre-wrap text-sm">{item.prompt}</p>
            {open && item.options.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {item.options.map((option) => (
                  <Button
                    key={option.id}
                    size="sm"
                    variant={option.style === "primary" || option.id === "approve" ? "default" : "outline"}
                    disabled={item.answering}
                    title={option.description}
                    onClick={() => onAnswer(item.id, option.id)}
                  >
                    {option.label}
                  </Button>
                ))}
                {item.answering && <Loader2 className="h-4 w-4 animate-spin self-center text-muted-foreground" />}
              </div>
            )}
            {!open && (
              <p className="text-xs text-muted-foreground">
                {item.outcome === "accepted" ? "Approved." : item.outcome === "declined" ? "Declined." : "No longer waiting for an answer."}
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
  working: boolean;
  disabled: boolean;
  placeholder: string;
  onSend: (text: string) => void;
  onStop: () => void;
}

function Composer({ working, disabled, placeholder, onSend, onStop }: ComposerProps) {
  const [value, setValue] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  const canSend = !working && !disabled && value.trim().length > 0;
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!canSend) return;
    onSend(value);
    setValue("");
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
        value={value}
        disabled={disabled}
        onChange={(e) => setValue(e.target.value)}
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
  initialSessionId: string | null;
  onSessionCreated: (sessionId: string, firstMessage: string) => void;
  onActivity: (sessionId: string) => void;
}

function ChatView({ view, initialSessionId, onSessionCreated, onActivity, compact, onPending }: ChatViewProps) {
  const chat = useAgentChat({ view, initialSessionId, onSessionCreated, onActivity });
  const pending = !chat.ended && (chat.sending || chat.working ||
    chat.items.some(item => item.kind === "prompt" && item.answering && !item.outcome));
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
  const empty = chat.items.length === 0 && !chat.loadingHistory;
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
          <Composer working={false} disabled={false} placeholder="Ask Eve" onSend={send} onStop={chat.stop} />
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
            <Item key={`${item.kind}:${item.id}`} item={item} onAnswer={chat.answer} />
          ))}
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
          working={chat.working}
          disabled={chat.sending || chat.ended || chat.loadingHistory}
          placeholder={chat.ended ? "This conversation has ended. Start a new chat." : "Reply to Eve"}
          onSend={send}
          onStop={chat.stop}
        />
        <p className="mt-2 text-center text-xs text-muted-foreground">{footnote}</p>
      </div>
    </div>
  );
}

// --- Page ----------------------------------------------------------------------

function Workspace({ view, label, compact, onPending }: ChatLayout & { view: AgentScope; label: string }) {
  const [conversations, setConversations] = useState<SavedConversation[]>([]);
  const [ready, setReady] = useState(false);
  const [listFailed, setListFailed] = useState(false);
  // viewKey remounts the chat. Accepting the first send must not remount it.
  const [active, setActive] = useState<{ viewKey: string; initialSessionId: string | null; sessionId: string | null }>({
    viewKey: "new-0",
    initialSessionId: null,
    sessionId: null,
  });
  const [listOpen, setListOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const counter = useRef(0);
  const sidebar = !compact && listOpen;

  useEffect(() => {
    let cancelled = false;
    listMyConversations(view.scope).then((rows) => {
      if (cancelled) return;
      const restored = restoreConversations(view, rows);
      setConversations(restored.conversations);
      const sessionId = restored.sessionId;
      if (sessionId) setActive({ viewKey: `saved-${sessionId}`, initialSessionId: sessionId, sessionId });
    }).catch(() => {
      if (!cancelled) setListFailed(true);
    }).finally(() => {
      if (!cancelled) setReady(true);
    });
    return () => { cancelled = true; };
  }, [view]);

  const newChat = () => {
    setMobileOpen(false);
    rememberSession(view, null);
    counter.current += 1;
    setActive({ viewKey: `new-${counter.current}`, initialSessionId: null, sessionId: null });
  };

  const open = (sessionId: string) => {
    setMobileOpen(false);
    if (sessionId === active.sessionId) return;
    rememberSession(view, sessionId);
    setActive({ viewKey: `saved-${sessionId}`, initialSessionId: sessionId, sessionId });
  };

  const remove = (sessionId: string) => {
    setConversations((list) => list.filter((item) => item.sessionId !== sessionId));
    setMobileOpen(false);
    if (sessionId === active.sessionId) newChat();
  };

  const onSessionCreated = useCallback(
    (sessionId: string, firstMessage: string) => {
      rememberSession(view, sessionId);
      setConversations((list) => [{ sessionId, title: titleFrom(firstMessage) }, ...list].slice(0, 50));
      setActive((current) => ({ ...current, sessionId }));
    },
    [view],
  );

  const onActivity = useCallback((sessionId: string) => {
    setConversations((list) => [...list.filter((c) => c.sessionId === sessionId), ...list.filter((c) => c.sessionId !== sessionId)]);
  }, []);

  if (!ready) return <p role="status" className="p-4">Checking conversations…</p>;
  if (listFailed) return <p role="alert" className="p-4">Eve couldn’t verify access. Check the selected account, Eve’s assignment and active modules, then reload.</p>;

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
                  c.sessionId === active.sessionId && "bg-muted font-medium",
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
        </div>
        <AgentMemoryDialog view={view} label={label} open={memoryOpen} onOpenChange={setMemoryOpen} />
        <div className="min-h-0 flex-1">
          <ChatView compact={compact} onPending={onPending} view={view} key={active.viewKey} initialSessionId={active.initialSessionId} onSessionCreated={onSessionCreated} onActivity={onActivity} />
        </div>
      </section>
    </div>
  );
}

/** Keyed by person and selection so switching accounts also exits agency mode. */
function ScopePicker({ userId, compact, onPending, controls }: ChatLayout & { userId: string }) {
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
        <Workspace key={view.scope} view={view} label={label} compact={compact} onPending={onPending} />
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

  return <ScopePicker {...layout} key={`${userId}:${selectedClient?.id}:${selectionConfirmed}`} userId={userId} />;
}
