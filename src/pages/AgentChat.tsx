import { type FormEvent, type KeyboardEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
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
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ArticleMarkdown } from "@/components/support-docs/ArticleMarkdown";
import { useUserRole } from "@/hooks/useUserRole";
import { useAgentChat } from "@/hooks/useAgentChat";
import type { ChatItem } from "@/lib/agentChat/conversation";
import { type SavedConversation, loadConversations, mergeServerConversations, removeConversation, titleFrom, touchConversation } from "@/lib/agentChat/store";
import { listMyConversations } from "@/lib/agentChat/memory";
import { AgentMemoryDialog } from "@/components/agent/AgentMemoryDialog";
import { cn } from "@/lib/utils";

const SUGGESTIONS = [
  "Which clients can you see, and which modules are active for each?",
  "Summarise the open fulfillment tasks for Demo Construction Co.",
  "Draft a blog outline that answers one of a client's buyer questions.",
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
        className="max-h-[200px] flex-1 resize-none bg-transparent py-2 text-sm leading-relaxed outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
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

interface ChatViewProps {
  initialSessionId: string | null;
  onSessionCreated: (sessionId: string, firstMessage: string) => void;
  onActivity: (sessionId: string) => void;
}

function ChatView({ initialSessionId, onSessionCreated, onActivity }: ChatViewProps) {
  const chat = useAgentChat({ initialSessionId, onSessionCreated, onActivity });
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
  }, [chat.items, chat.working]);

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
    ? "The agent reads live client records and can be wrong. Check anything important."
    : "Test environment: the agent works on synthetic clients only. Check anything important.";

  if (empty) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-4">
        <div className="w-full max-w-2xl space-y-6">
          <h1 className="text-center text-3xl font-semibold tracking-tight">What can I help with?</h1>
          <Composer working={false} disabled={false} placeholder="Ask the Spearlance agent" onSend={send} onStop={chat.stop} />
          <div className="grid gap-2 sm:grid-cols-2">
            {SUGGESTIONS.map((suggestion) => (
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
          disabled={chat.ended}
          placeholder={chat.ended ? "This conversation has ended. Start a new chat." : "Reply to the agent"}
          onSend={send}
          onStop={chat.stop}
        />
        <p className="mt-2 text-center text-xs text-muted-foreground">{footnote}</p>
      </div>
    </div>
  );
}

// --- Page ----------------------------------------------------------------------

function Workspace({ userId }: { userId: string }) {
  const [conversations, setConversations] = useState<SavedConversation[]>(() => loadConversations(userId));
  // `viewKey` remounts the chat; `sessionId` only marks which row is selected.
  const [active, setActive] = useState<{ viewKey: string; initialSessionId: string | null; sessionId: string | null }>({
    viewKey: "new-0",
    initialSessionId: null,
    sessionId: null,
  });
  const [listOpen, setListOpen] = useState(true);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const counter = useRef(0);

  // Conversations recorded on the server (started in another browser, say) join the list.
  useEffect(() => {
    let cancelled = false;
    listMyConversations().then((rows) => {
      if (!cancelled && rows.length) setConversations(mergeServerConversations(userId, rows));
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const newChat = () => {
    counter.current += 1;
    setActive({ viewKey: `new-${counter.current}`, initialSessionId: null, sessionId: null });
  };

  const open = (sessionId: string) => {
    if (sessionId === active.sessionId) return;
    setActive({ viewKey: `saved-${sessionId}`, initialSessionId: sessionId, sessionId });
  };

  const remove = (sessionId: string) => {
    setConversations(removeConversation(userId, sessionId));
    if (sessionId === active.sessionId) newChat();
  };

  const onSessionCreated = useCallback(
    (sessionId: string, firstMessage: string) => {
      setConversations(touchConversation(userId, sessionId, titleFrom(firstMessage)));
      setActive((current) => ({ ...current, sessionId }));
    },
    [userId],
  );

  const onActivity = useCallback((sessionId: string) => setConversations(touchConversation(userId, sessionId)), [userId]);

  return (
    <div className="-m-6 flex h-[calc(100vh-4rem)] bg-background">
      {listOpen && (
        <aside className="hidden w-64 shrink-0 flex-col border-r border-border bg-card/50 md:flex">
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
            <Button variant="ghost" size="sm" className="w-full justify-start gap-2 text-muted-foreground" onClick={() => setMemoryOpen(true)}>
              <Brain className="h-4 w-4" />
              Memory
            </Button>
          </div>
        </aside>
      )}
      <section className="relative min-w-0 flex-1">
        <div className="absolute left-2 top-2 z-10 flex gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="hidden h-8 w-8 md:inline-flex"
            onClick={() => setListOpen((v) => !v)}
            aria-label={listOpen ? "Hide conversations" : "Show conversations"}
          >
            <PanelLeft className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" className={cn("h-8 w-8", listOpen && "md:hidden")} onClick={newChat} aria-label="New chat">
            <MessageSquarePlus className="h-4 w-4" />
          </Button>
        </div>
        <AgentMemoryDialog open={memoryOpen} onOpenChange={setMemoryOpen} />
        <ChatView key={active.viewKey} initialSessionId={active.initialSessionId} onSessionCreated={onSessionCreated} onActivity={onActivity} />
      </section>
    </div>
  );
}

export default function AgentChat() {
  const { isAdmin, isLoading: roleLoading } = useUserRole();
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null));
  }, []);

  if (roleLoading || !userId) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center" aria-busy="true">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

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

  return <Workspace userId={userId} />;
}
