// HTTP access to the agent through the `agent-chat` edge function, which holds
// the agent's secrets. The browser only ever sends the staff session token.

import type { AgentScope } from "./store";
import { supabase } from "@/integrations/supabase/client";

const BASE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/agent-chat`;
const STREAM_VERSION = "27";

export class AgentRequestError extends Error {
  status: number;
  code?: string;
  /** False when trying again cannot help (signed out, forbidden, ended, wrong version). */
  retryable: boolean;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "AgentRequestError";
    this.status = status;
    this.code = code;
    this.retryable = status >= 500 || status === 425 || status === 429;
  }
}

async function authHeaders(view: AgentScope): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new AgentRequestError(401, "You are signed out. Sign in again.");
  if (data.session?.user.id !== view.userId) throw new AgentRequestError(403, "Your account changed. Reload to continue.");
  return { "x-eve-scope": view.scope, Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY };
}

function friendly(status: number, code: string | undefined, message: string | undefined): string {
  if (status === 401) return "Your sign-in has expired. Sign in again.";
  if (status === 403) return message ?? "Your account cannot use the agent.";
  if (status === 409 || code === "session_not_active" || code === "session_expired") {
    return "This conversation has ended. Start a new chat to continue.";
  }
  if (status === 429) return message ?? "Too many requests. Wait a moment and try again.";
  if (status === 503 && code === "NOT_CONFIGURED") return "The agent is not connected in this environment yet.";
  if (status === 404 && code === "NOT_AVAILABLE") return "The agent is not available in this environment.";
  return message ?? "The agent could not be reached. Try again.";
}

async function toError(res: Response): Promise<AgentRequestError> {
  let code: string | undefined;
  let message: string | undefined;
  try {
    const body = await res.json();
    const error = body?.error;
    code = typeof error?.code === "string" ? error.code : typeof body?.code === "string" ? body.code : undefined;
    message = typeof error?.message === "string" ? error.message : typeof body?.message === "string" ? body.message : undefined;
  } catch {
    // Not JSON; the status is enough.
  }
  // Upstream text is shown only for codes this app wrote itself.
  const own = code !== undefined && /^[A-Z_]+$/.test(code);
  return new AgentRequestError(res.status, friendly(res.status, code, own ? message : undefined), code);
}

export interface Accepted {
  sessionId: string;
  deliveryId: string;
}

async function post(view: AgentScope, path: string, body?: unknown): Promise<Accepted> {
  const headers = await authHeaders(view);
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: body === undefined ? headers : { ...headers, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw await toError(res);
  const data = await res.json();
  if (typeof data?.sessionId !== "string" || typeof data?.deliveryId !== "string") {
    throw new AgentRequestError(502, "The agent sent an unexpected reply. Try again.");
  }
  return { sessionId: data.sessionId, deliveryId: data.deliveryId };
}

export const startSession = (view: AgentScope, message: string) => post(view, "/session", { message });
export const sendMessage = (view: AgentScope, sessionId: string, message: string) => post(view, `/session/${sessionId}`, { message });
export const sendAnswer = (view: AgentScope, sessionId: string, interactionId: string, optionId: string) =>
  post(view, `/session/${sessionId}`, { answers: [{ interactionId, optionId }] });
export const cancelTurn = (view: AgentScope, sessionId: string) => post(view, `/session/${sessionId}/cancel`);

/**
 * Reads stored stream lines from `startIndex`. With `follow: false` the read
 * stops at the recorded end; otherwise it follows until the server closes the
 * connection (the caller reconnects from its cursor).
 */
export async function* streamLines(
  view: AgentScope,
  sessionId: string,
  options: { startIndex: number; follow: boolean; signal: AbortSignal },
): AsyncGenerator<unknown> {
  const headers = await authHeaders(view);
  const query = new URLSearchParams({ startIndex: String(options.startIndex) });
  if (!options.follow) query.set("follow", "false");
  const res = await fetch(`${BASE}/session/${sessionId}/stream?${query}`, { headers, signal: options.signal });
  if (!res.ok) throw await toError(res);
  const version = res.headers.get("x-eve-stream-version");
  if (version !== null && version !== STREAM_VERSION) {
    const error = new AgentRequestError(502, "The agent was updated and this page cannot read it yet. Reload the page.");
    error.retryable = false;
    throw error;
  }
  if (!res.body) return;

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline !== -1) {
        const raw = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (raw) yield JSON.parse(raw);
        newline = buffer.indexOf("\n");
      }
    }
    // A final line without a newline is an incomplete write; it is re-read on reconnect.
  } finally {
    reader.cancel().catch(() => undefined);
  }
}
