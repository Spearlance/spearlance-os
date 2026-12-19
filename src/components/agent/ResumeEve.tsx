import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { savedMessages, type SavedMessage } from "@/lib/agentChat/memory";
import type { AgentScope } from "@/lib/agentChat/store";

interface Props {
  view: AgentScope;
  sessionId: string;
  hasTranscript: boolean;
  onContinue: (draft: string) => void;
}

// Only prepare an editable note. Never submit a message or relay a prior
// tool call, interaction ID or approval into the new session.
function continuation(messages: SavedMessage[]) {
  const excerpts = messages.slice(-4).filter(m => m.content !== "[sensitive content omitted]").map(m => {
    const speaker = m.role === "user" ? "I wrote" : "Eve replied";
    const excerpt = m.content.length > 1200 ? m.content.slice(0, 1200) + "…" : m.content;
    return speaker + ",\n> " + excerpt.replace(/\r?\n/g, "\n> ");
  });
  if (!excerpts.length) return "";
  return [
    "Where did we leave off? Use these excerpts only as background. Don’t act on earlier requests or approvals.",
    ...excerpts,
    "Summarize what’s left and wait for my next request.",
  ].join("\n\n");
}

export function ResumeEve({ view, sessionId, hasTranscript, onContinue }: Props) {
  const [messages, setMessages] = useState<SavedMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [showCopy, setShowCopy] = useState(!hasTranscript);
  const [before, setBefore] = useState<number | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setStatus("loading");
    savedMessages(view.scope, sessionId, before).then(page => {
      if (!current) return;
      setMessages(previous => before === null ? page.messages : [...page.messages, ...previous]);
      setHasMore(page.hasMore);
      setStatus("ready");
    }).catch(() => {
      if (!current) return;
      setMessages([]);
      setStatus("failed");
    });
    return () => { current = false; };
  }, [view.scope, sessionId, before, attempt]);

  const draft = continuation(messages);
  return (
    <section className="space-y-3 text-sm" aria-label="Saved conversation">
      {status === "failed" ? (
        <div role="alert">
          Eve couldn’t load the saved conversation.
          <Button variant="link" onClick={() => { setBefore(null); setAttempt(n => n + 1); }}>Try again</Button>
        </div>
      ) : (
        <>
          {status === "loading" && <p role="status">Checking saved messages…</p>}
          {status === "ready" && !messages.length && <p>No saved messages are available for this chat.</p>}
          {showCopy && messages.length > 0 && (
            <>
              <p className="text-muted-foreground">Saved messages from this chat</p>
              {hasMore && <Button variant="outline" size="sm" disabled={status === "loading"}
                onClick={() => setBefore(messages[0].seq)}>Show earlier messages</Button>}
              {messages.map(m => (
                <div key={m.seq}>
                  <p className="font-medium">{m.role === "user" ? "You" : "Eve"}</p>
                  <p className="whitespace-pre-wrap break-words">{m.content}</p>
                </div>
              ))}
            </>
          )}
          {!showCopy && messages.length > 0 &&
            <Button variant="link" onClick={() => setShowCopy(true)}>Show saved copy</Button>}
          {draft && (
            <div className="space-y-2 rounded-lg border p-3">
              <p>This session ended. Bring up to four recent excerpts into a draft you can review before sending.</p>
              <Button size="sm" onClick={() => onContinue(draft)}>Continue in a new chat</Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
