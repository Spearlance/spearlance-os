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
import { AgentRequestError, cancelTurn, sendAnswer, sendMessage, startSession, streamLines } from "@/lib/agentChat/transport";

const MAX_RECONNECTS = 6;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const messageOf = (e: unknown) => (e instanceof AgentRequestError ? e.message : "The agent could not be reached. Try again.");

interface Options {
  /** A saved conversation to reopen, or null for a new chat. Read once: remount to change it. */
  initialSessionId: string | null;
  /** Called when the first message creates the conversation. */
  onSessionCreated: (sessionId: string, firstMessage: string) => void;
  /** Called after each later message is accepted, so the list can reorder. */
  onActivity: (sessionId: string) => void;
}

/**
 * One conversation with the agent: sends messages, follows the event stream
 * while the agent works, and reconnects from its cursor if the connection drops.
 */
export function useAgentChat({ initialSessionId, onSessionCreated, onActivity }: Options) {
  const [state, setState] = useState<ChatState>(emptyChat);
  const [loadingHistory, setLoadingHistory] = useState(initialSessionId !== null);

  const stateRef = useRef(state);
  const sessionRef = useRef<string | null>(initialSessionId);
  const disposedRef = useRef(false);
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
          const lines = streamLines(sessionId, {
            startIndex: stateRef.current.nextLine,
            follow: !catchingUp,
            signal: controller.signal,
          });
          for await (const line of lines) {
            failures = 0;
            update((s) => applyLine(s, line));
            if (!catchingUp && !shouldFollow(stateRef.current)) break;
          }
          if (catchingUp) {
            catchUpRef.current = false;
            setLoadingHistory(false);
          }
        } catch (e) {
          if (disposedRef.current) break;
          failures += 1;
          const fatal = e instanceof AgentRequestError && !e.retryable;
          if (fatal || failures > MAX_RECONNECTS) {
            catchUpRef.current = false;
            setLoadingHistory(false);
            update((s) => addNotice({ ...s, waiting: [] }, "stream.error", fatal ? messageOf(e) : "The connection to the agent was lost. Reload the page to see the latest."));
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
  }, [update]);

  useEffect(() => {
    disposedRef.current = false;
    if (initialSessionId) void follow();
    return () => {
      // Leaving the page only stops listening. It does not stop the agent's work.
      disposedRef.current = true;
      connectionRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = useCallback(
    async (text: string) => {
      const message = text.trim();
      if (!message || stateRef.current.ended) return;
      const localId = `local-${crypto.randomUUID()}`;
      update((s) => addOutgoing(s, localId, message));
      try {
        const existing = sessionRef.current;
        const accepted = existing ? await sendMessage(existing, message) : await startSession(message);
        if (disposedRef.current) return;
        sessionRef.current = accepted.sessionId;
        update((s) => markAccepted(s, localId, accepted.deliveryId));
        if (existing) onActivity(existing);
        else onSessionCreated(accepted.sessionId, message);
        void follow();
      } catch (e) {
        if (!disposedRef.current) update((s) => markSendFailed(s, localId, messageOf(e)));
      }
    },
    [follow, onActivity, onSessionCreated, update],
  );

  const answer = useCallback(
    async (interactionId: string, optionId: string) => {
      const sessionId = sessionRef.current;
      if (!sessionId) return;
      update((s) => markAnswering(s, interactionId, true));
      try {
        const accepted = await sendAnswer(sessionId, interactionId, optionId);
        if (disposedRef.current) return;
        update((s) => markAccepted(s, null, accepted.deliveryId));
        void follow();
      } catch (e) {
        if (!disposedRef.current) update((s) => addNotice(markAnswering(s, interactionId, false), `${interactionId}.error`, messageOf(e)));
      }
    },
    [follow, update],
  );

  const stop = useCallback(async () => {
    const sessionId = sessionRef.current;
    if (!sessionId) return;
    try {
      const accepted = await cancelTurn(sessionId);
      if (disposedRef.current) return;
      update((s) => markAccepted(s, null, accepted.deliveryId));
      void follow();
    } catch (e) {
      if (!disposedRef.current) update((s) => addNotice(s, "stop.error", messageOf(e)));
    }
  }, [follow, update]);

  return {
    items: state.items,
    working: isWorking(state),
    /** Background work (such as a subagent) is still running after the reply. */
    backgroundWork: !isWorking(state) && state.openTasks.length > 0,
    ended: state.ended,
    loadingHistory,
    send,
    answer,
    stop,
  };
}
