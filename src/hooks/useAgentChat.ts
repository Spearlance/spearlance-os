import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ChatState,
  addNotice,
  addOutgoing,
  applyLine,
  emptyChat,
  isWorking,
  markAccepted,
  markAnswering,
  markSendFailed,
  shouldFollow,
} from "@/lib/agentChat/conversation";
import type { AgentScope, ChatThread } from "@/lib/agentChat/store";
import { type Accepted, AgentRequestError, cancelTurn, sendAnswer, sendMessage, startSession, streamLines } from "@/lib/agentChat/transport";

const MAX_RECONNECTS = 6;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const messageOf = (e: unknown) => (e instanceof AgentRequestError ? e.message : "The agent could not be reached. Try again.");
const expiredSession = (e: unknown) => e instanceof AgentRequestError &&
  (e.status === 409 || e.status === 410 || (e.status === 404 && e.code !== "NOT_AVAILABLE"));
const denied = (e: unknown) => e instanceof AgentRequestError && (e.status === 401 || e.status === 403);

// A POST can outlive the visible client. Save its receipt on the original
// thread before the mounted view decides whether to follow the stream.
function track(thread: ChatThread, request: Promise<Accepted>, message?: string) {
  const result = request.then((accepted) => {
    if (thread.sessionId && accepted.sessionId !== thread.sessionId) {
      throw new AgentRequestError(502, "Unexpected conversation. Reload to continue.");
    }
    thread.sessionId = accepted.sessionId;
    thread.deliveryId = accepted.deliveryId;
    return accepted;
  });
  thread.pending = result.then(() => undefined, (error) => {
    if (denied(error)) thread.draft = "";
    else if (message && !thread.draft) thread.draft = message;
  });
  return result;
}

interface Options {
  view: AgentScope;
  thread: ChatThread;
  /** A saved conversation to reopen, or null for a new chat. Read once: remount to change it. */
  initialSessionId: string | null;
  /** Called when the first message creates the conversation. */
  onSessionCreated: (sessionId: string, firstMessage: string, detached: boolean) => void;
  /** Called after each later message is accepted, so the list can reorder. */
  onActivity: (sessionId: string) => void;
}

/**
 * One conversation with the agent: sends messages, follows the event stream
 * while the agent works, and reconnects from its cursor if the connection drops.
 */
export function useAgentChat({ view, thread, initialSessionId, onSessionCreated, onActivity }: Options) {
  const [state, setState] = useState<ChatState>(emptyChat);
  const [loadingHistory, setLoadingHistory] = useState(initialSessionId !== null);
  const [knownExpired, setKnownExpired] = useState(false);

  const stateRef = useRef(state);
  const sessionRef = useRef<string | null>(initialSessionId);
  const disposedRef = useRef(false);
  const sendingRef = useRef(false);
  const followingRef = useRef(false);
  const connectionRef = useRef<AbortController | null>(null);
  // A reopened conversation first reads what is already recorded, then follows only if work is running.
  const catchUpRef = useRef(initialSessionId !== null);

  const update = useCallback((fn: (s: ChatState) => ChatState) => {
    stateRef.current = fn(stateRef.current);
    setState(stateRef.current);
  }, []);

  const follow = useCallback(async () => {
    const sessionId = sessionRef.current;
    if (!sessionId || followingRef.current) return;
    followingRef.current = true;
    let failures = 0;
    try {
      while (!disposedRef.current && (catchUpRef.current || shouldFollow(stateRef.current))) {
        const catchingUp = catchUpRef.current;
        const controller = new AbortController();
        connectionRef.current = controller;
        try {
          const lines = streamLines(view, sessionId, {
            startIndex: stateRef.current.nextLine,
            follow: !catchingUp,
            signal: controller.signal,
          });
          for await (const line of lines) {
            if (disposedRef.current || controller.signal.aborted) break;
            failures = 0;
            update((s) => applyLine(s, line));
            if (thread.deliveryId && stateRef.current.settled.includes(thread.deliveryId)) thread.deliveryId = undefined;
            if (!catchingUp && !shouldFollow(stateRef.current)) break;
          }
          if (controller.signal.aborted) continue;
          if (catchingUp) {
            catchUpRef.current = false;
            setLoadingHistory(false);
          }
        } catch (e) {
          if (disposedRef.current) break;
          if (controller.signal.aborted) continue;
          failures += 1;
          const fatal = e instanceof AgentRequestError && !e.retryable;
          if (fatal || failures > MAX_RECONNECTS) {
            if (expiredSession(e)) setKnownExpired(true);
            if (denied(e)) thread.draft = "";
            catchUpRef.current = false;
            setLoadingHistory(false);
            const message = expiredSession(e) ? "This session has ended." :
              fatal ? messageOf(e) : "The connection to the agent was lost. Reload the page to see the latest.";
            update((s) => addNotice({ ...s, ended: true, turnOpen: false, openTasks: [], waiting: [] }, "stream.error", message));
            break;
          }
          await sleep(Math.min(500 * 2 ** (failures - 1), 8000));
        } finally {
          controller.abort();
        }
      }
    } finally {
      followingRef.current = false;
    }
  }, [thread, update, view]);

  useEffect(() => {
    disposedRef.current = false;
    let cancelled = false;
    const resume = async () => {
      // A history selection can return to a saved thread before its last
      // reply or approval has been accepted. Replay only after the receipt.
      await thread.pending;
      if (cancelled) return;
      const deliveryId = thread.deliveryId;
      if (deliveryId) update(s => markAccepted(s, null, deliveryId));
      void follow();
    };
    if (initialSessionId) void resume();
    return () => {
      // Leaving the page only stops listening. It does not stop the agent's work.
      cancelled = true;
      disposedRef.current = true;
      connectionRef.current?.abort();
    };
  }, [follow, initialSessionId, thread, update]);

  const send = useCallback(
    async (text: string) => {
      const message = text.trim();
      if (!message || sendingRef.current || disposedRef.current || catchUpRef.current || stateRef.current.ended || isWorking(stateRef.current)) return;
      sendingRef.current = true;
      const localId = `local-${crypto.randomUUID()}`;
      update((s) => addOutgoing(s, localId, message));
      try {
        const existing = sessionRef.current;
        const accepted = await track(thread, existing ? sendMessage(view, existing, message) : startSession(view, message), message);
        if (!existing) onSessionCreated(accepted.sessionId, message, disposedRef.current);
        if (disposedRef.current) return;
        sessionRef.current = accepted.sessionId;
        update((s) => markAccepted(s, localId, accepted.deliveryId));
        if (existing) onActivity(existing);
        void follow();
      } catch (e) {
        if (!disposedRef.current) {
          const expired = sessionRef.current && expiredSession(e);
          if (expired) setKnownExpired(true);
          update((s) => markSendFailed(s, localId, expired ? "Message not sent. This session has ended." : messageOf(e)));
        }
      } finally {
        sendingRef.current = false;
      }
    },
    [follow, onActivity, onSessionCreated, thread, update, view],
  );

  const answer = useCallback(
    async (interactionId: string, optionId: string) => {
      const sessionId = sessionRef.current;
      if (!sessionId || disposedRef.current || catchUpRef.current || stateRef.current.ended) return;
      update((s) => markAnswering(s, interactionId, true));
      try {
        const accepted = await track(thread, sendAnswer(view, sessionId, interactionId, optionId));
        if (disposedRef.current) return;
        update((s) => markAccepted(s, null, accepted.deliveryId));
        void follow();
      } catch (e) {
        if (!disposedRef.current) update((s) => addNotice(markAnswering(s, interactionId, false), `${interactionId}.error`, messageOf(e)));
      }
    },
    [follow, thread, update, view],
  );

  const stop = useCallback(async () => {
    const sessionId = sessionRef.current;
    if (!sessionId || disposedRef.current || catchUpRef.current || stateRef.current.ended) return;
    try {
      const accepted = await track(thread, cancelTurn(view, sessionId));
      if (disposedRef.current) return;
      update((s) => markAccepted(s, null, accepted.deliveryId));
      void follow();
    } catch (e) {
      if (!disposedRef.current) update((s) => addNotice(s, "stop.error", messageOf(e)));
    }
  }, [follow, thread, update, view]);

  return {
    items: state.items,
    sending: state.items.some((item) => item.kind === "user" && item.state === "sending" && !item.deliveryId),
    working: isWorking(state),
    /** Background work (such as a subagent) is still running after the reply. */
    backgroundWork: !isWorking(state) && state.openTasks.length > 0,
    sessionId: sessionRef.current,
    ended: state.ended || knownExpired,
    expired: knownExpired || (state.ended && !state.items.some(i => i.kind === "notice" && i.id === "stream.error")),
    loadingHistory,
    send,
    answer,
    stop,
  };
}
