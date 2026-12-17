import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Maximize2, Minimize2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ChatTabs } from "@/lib/agentChat/store";
import spearlanceLogo from "@/assets/spearlance-logo-white.png";

const AgentChat = lazy(() => import("@/pages/AgentChat"));

// One mounted workspace across the two layouts. No prompt, client name, session
// key or draft goes through navigation state. Changing identity resets the dock.
export function EveDock({ fullPage }: { fullPage: boolean }) {
  const navigate = useNavigate();
  const { key: routeKey } = useLocation();
  const [panelOpen, setPanelOpen] = useState(false);
  const [tabs] = useState<ChatTabs>(() => new Map());
  // Invalidate late receipts synchronously when this admin's dock is removed.
  useLayoutEffect(() => () => tabs.clear(), [tabs]);
  const [pending, setPending] = useState(false);
  const fromPanel = useRef<string | null>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const visible = fullPage || panelOpen;

  useEffect(() => {
    if (!fullPage && fromPanel.current !== routeKey) {
      fromPanel.current = null;
      setPanelOpen(false);
    }
  }, [fullPage, routeKey]);

  useEffect(() => {
    if (!visible && restoreFocus.current) {
      launcher.current?.focus();
      restoreFocus.current = false;
    }
  }, [visible]);

  const close = () => {
    restoreFocus.current = true;
    setPanelOpen(false);
  };
  const expand = () => {
    fromPanel.current = routeKey;
    navigate("/agent");
  };

  const controls = fullPage ? (
    fromPanel.current && (
      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => navigate(-1)}
        aria-label="Minimize Eve" title="Return to panel">
        <Minimize2 className="h-4 w-4" />
      </Button>
    )
  ) : (
    <>
      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={expand}
        aria-label="Open full chat" title="Open full chat">
        <Maximize2 className="h-4 w-4" />
      </Button>
      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={close}
        aria-label="Close Eve" title="Close Eve">
        <X className="h-4 w-4" />
      </Button>
    </>
  );

  return (
    <>
      {!visible && (
        <button ref={launcher} type="button" aria-label="Open Eve" title="Open Eve" onClick={() => setPanelOpen(true)}
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-emerald-950 px-5 py-3 text-sm font-semibold text-white shadow-lg transition-colors hover:bg-emerald-900 dark:ring-1 dark:ring-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <img src={spearlanceLogo} alt="" className="h-5 w-5" /> Eve
        </button>
      )}
      {/* Keep in-flight sends, replies and decisions attached until settled.
          A subsequent open restores only threads the server still authorizes. */}
      {(visible || pending) && (
        <section
          aria-label="Eve chat"
          hidden={!visible}
          onKeyDown={event => {
            if (!fullPage && event.key === "Escape" && !event.defaultPrevented &&
                event.currentTarget.contains(event.target as Node)) close();
          }}
          className={cn(
            "min-w-0 overflow-hidden bg-background",
            fullPage ? "-m-6 h-[calc(100dvh-4rem)]" :
              "fixed inset-0 z-50 h-dvh sm:inset-auto sm:bottom-5 sm:right-5 sm:h-[min(46rem,calc(100dvh-2.5rem))] sm:w-[28rem] sm:rounded-2xl sm:border sm:shadow-2xl",
          )}
        >
          <Suspense fallback={<p className="p-4" role="status">Opening Eve…</p>}>
            <AgentChat tabs={tabs} compact={!fullPage} controls={controls} onPending={setPending} />
          </Suspense>
        </section>
      )}
    </>
  );
}
