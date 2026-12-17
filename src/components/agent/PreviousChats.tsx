import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import type { AgentScope } from "@/lib/agentChat/store";

// Old widget chats are available for reference only. Never pass their text to Eve.
async function readArchive({ userId, scope }: AgentScope, thread: string | null, signal: AbortSignal) {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || user?.id !== userId || signal.aborted) throw new Error("Account unavailable");

  const now = new Date().toISOString();
  if (!thread) {
    const result = await supabase.from("chat_conversations").select("id, title, updated_at")
      .eq("user_id", userId).eq("client_id", scope).is("archived_at", null).gt("auto_delete_at", now)
      .order("updated_at", { ascending: false }).abortSignal(signal);
    if (result.error) throw result.error;
    return { chats: result.data };
  }

  // Recheck ownership and retention with the message read, even if the list was valid.
  const result = await supabase.from("chat_conversations").select("id, chat_messages(id, role, content)")
    .eq("id", thread).eq("user_id", userId).eq("client_id", scope).is("archived_at", null).gt("auto_delete_at", now)
    .order("created_at", { referencedTable: "chat_messages" }).abortSignal(signal).single();
  if (result.error) throw result.error;
  return { messages: result.data.chat_messages.filter(message => message.role === "user" || message.role === "assistant") };
}

function Archive({ view }: { view: AgentScope }) {
  const [thread, setThread] = useState<string | null>(null);
  const [result, setResult] = useState<Awaited<ReturnType<typeof readArchive>> | "error" | null>(null);
  const { userId, scope } = view;
  useEffect(() => {
    const controller = new AbortController();
    readArchive({ userId, scope }, thread, controller.signal).then(
      (data) => { if (!controller.signal.aborted) setResult(data); },
      () => { if (!controller.signal.aborted) setResult("error"); },
    );
    return () => controller.abort();
  }, [userId, scope, thread]);

  const select = (id: string | null) => { setResult(null); setThread(id); };
  return (
    <div className="min-h-0 space-y-3 overflow-y-auto text-sm">
      {thread && <Button variant="outline" size="sm" onClick={() => select(null)}>Back to list</Button>}
      {!result ? <p role="status">Loading chats…</p> : result === "error" ? (
        <p role="alert">This history is unavailable. Close and reopen to try again.</p>
      ) : result.chats ? (
        result.chats.length ? result.chats.map((chat) => (
          <button className="block w-full break-words rounded-lg border p-3 text-left hover:bg-muted" type="button" key={chat.id} onClick={() => select(chat.id)}>
            {chat.title}
            <span className="block text-xs text-muted-foreground">{new Date(chat.updated_at).toLocaleString()}</span>
          </button>
        )) : <p>No previous chats for this account.</p>
      ) : result.messages.length ? result.messages.map((message) => (
        <div key={message.id}>
          <strong>{message.role === "user" ? "You" : "Previous assistant"}</strong>
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        </div>
      )) : <p>No saved messages.</p>}
    </div>
  );
}

export function PreviousChats({ view }: { view: AgentScope }) {
  if (!view.userId || !view.scope || view.scope === "agency") return null;
  return (
    <Dialog key={JSON.stringify([view.userId, view.scope])}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="w-full justify-start gap-2 text-muted-foreground">
          <History className="h-4 w-4" /> Previous assistant chats
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85dvh] max-w-2xl flex-col">
        <DialogHeader>
          <DialogTitle>Previous assistant chats</DialogTitle>
          <DialogDescription>Only your saved chats for this account appear here. These are read-only and stay separate from Eve.</DialogDescription>
        </DialogHeader>
        <Archive view={view} />
      </DialogContent>
    </Dialog>
  );
}
