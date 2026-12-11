import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  NOT_RECORDED,
  PAGE_RELATION_LABELS,
  UNSTAGED_LABEL,
  linkedEntities,
  type BuyerQuestionMapModel,
  type QuestionNode,
  type RelationState,
} from "@/lib/fulfillment/buyerQuestionMap";
import { COVERAGE_STYLES, CoverageBadge, RelationStateBadge, evidenceLabel } from "./badges";

interface Props {
  model: BuyerQuestionMapModel;
  /** Already filtered; the same array the table receives. */
  questions: QuestionNode[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const QuestionCard = memo(function QuestionCard({
  question,
  selected,
  onSelect,
}: {
  question: QuestionNode;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const pages = question.pageLinks.length;
  return (
    <button
      type="button"
      data-node={`q:${question.id}`}
      aria-pressed={selected}
      onClick={() => onSelect(question.id)}
      className={cn(
        "w-full rounded-md border border-l-4 bg-card p-2.5 text-left text-card-foreground shadow-sm transition-colors hover:bg-muted/60",
        COVERAGE_STYLES[question.coverage].edge,
        selected && "bg-muted ring-2 ring-foreground",
        focusRing,
      )}
    >
      <span className="block text-sm font-medium leading-snug break-words">{question.text || NOT_RECORDED}</span>
      <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
        <CoverageBadge state={question.coverage} />
      </span>
      <span className="mt-1.5 block text-xs text-muted-foreground">
        Evidence: {evidenceLabel(question.evidenceType)} · {pages} {pages === 1 ? "page" : "pages"}
      </span>
    </button>
  );
});

interface Line {
  key: string;
  d: string;
  state: RelationState;
}

function LinkedItem({
  nodeId,
  title,
  subtitle,
  questionCount,
  hasSelection,
  link,
  relationLabel,
}: {
  nodeId: string;
  title: string;
  subtitle?: string | null;
  questionCount: number;
  hasSelection: boolean;
  link?: { relationState: RelationState };
  relationLabel?: string;
}) {
  const linked = !!link;
  return (
    <li
      data-node={nodeId}
      className={cn(
        "rounded-md border bg-card p-2 text-sm",
        hasSelection && !linked && "opacity-45",
        linked && "border-foreground bg-muted",
        linked && link.relationState === "proposed" && "border-dashed",
      )}
    >
      <p className="font-medium leading-snug break-words">{title}</p>
      {subtitle && <p className="text-xs text-muted-foreground break-all">{subtitle}</p>}
      {linked ? (
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="sr-only">Linked to the selected question:</span>
          {relationLabel && <span>{relationLabel}</span>}
          <RelationStateBadge state={link.relationState} />
        </p>
      ) : (
        <p className="mt-1 text-xs text-muted-foreground">
          {questionCount} {questionCount === 1 ? "question" : "questions"}
        </p>
      )}
    </li>
  );
}

function clampToClip(el: Element, x: number, y: number): { x: number; y: number } {
  const clip = el.closest("[data-clip]");
  if (!clip) return { x, y };
  const r = clip.getBoundingClientRect();
  return { x, y: Math.min(Math.max(y, r.top + 4), r.bottom - 4) };
}

/**
 * Stage columns on top, linked pages, services and markets below. Connector
 * lines are decorative: the same links are listed as text in the lower lane
 * (and in the detail panel and table), so the SVG is hidden from assistive tech.
 */
export function BuyerQuestionMapView({ model, questions, selectedId, onSelect }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const busRef = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<Line[]>([]);

  const visibleIds = useMemo(() => new Set(questions.map((q) => q.id)), [questions]);
  const lane = useMemo(() => linkedEntities(model, questions), [model, questions]);

  const columns = useMemo(
    () =>
      model.stages.map((stage) => ({
        stage,
        questions: stage.questionIds.filter((id) => visibleIds.has(id)).map((id) => model.questionById.get(id)!),
      })),
    [model, visibleIds],
  );
  const unstaged = useMemo(
    () => model.unstagedQuestionIds.filter((id) => visibleIds.has(id)).map((id) => model.questionById.get(id)!),
    [model, visibleIds],
  );

  const selected = selectedId && visibleIds.has(selectedId) ? (model.questionById.get(selectedId) ?? null) : null;
  const pageLinks = useMemo(() => new Map((selected?.pageLinks ?? []).map((l) => [l.pageId, l])), [selected]);
  const serviceLinks = useMemo(() => new Map((selected?.serviceLinks ?? []).map((l) => [l.serviceId, l])), [selected]);
  const marketLinks = useMemo(() => new Map((selected?.marketLinks ?? []).map((l) => [l.marketId, l])), [selected]);

  const measure = useCallback(() => {
    const root = rootRef.current;
    const bus = busRef.current;
    if (!root || !bus || !selected) {
      setLines((prev) => (prev.length ? [] : prev));
      return;
    }
    const source = root.querySelector(`[data-node="q:${selected.id}"]`);
    if (!source) {
      setLines([]);
      return;
    }
    const origin = root.getBoundingClientRect();
    const s = source.getBoundingClientRect();
    const start = clampToClip(source, s.right, s.top + s.height / 2);
    const busRect = bus.getBoundingClientRect();
    const targets: { key: string; state: RelationState }[] = [
      ...selected.pageLinks.map((l) => ({ key: `p:${l.pageId}`, state: l.relationState })),
      ...selected.serviceLinks.map((l) => ({ key: `s:${l.serviceId}`, state: l.relationState })),
      ...selected.marketLinks.map((l) => ({ key: `m:${l.marketId}`, state: l.relationState })),
    ];
    const next: Line[] = [];
    for (const target of targets) {
      const el = root.querySelector(`[data-node="${target.key}"]`);
      if (!el) continue;
      const t = el.getBoundingClientRect();
      // Verified and proposed lines run on separate tracks so a dashed line is never hidden under a solid one.
      const track = target.state === "verified" ? 0 : 5;
      const x1 = start.x - origin.left;
      const y1 = start.y - origin.top + (track ? 4 : -4);
      const gutterX = s.right - origin.left + 6 + track;
      const busY = busRect.top - origin.top + busRect.height / 2 - 2 + track;
      const targetGutterX = t.left - origin.left - 12 + track;
      const x2 = t.left - origin.left;
      const y2 = t.top - origin.top + Math.min(t.height / 2, 18) + (track ? 4 : -4);
      next.push({
        key: target.key,
        state: target.state,
        d: `M ${x1} ${y1} H ${gutterX} V ${busY} H ${targetGutterX} V ${y2} H ${x2}`,
      });
    }
    setLines(next);
  }, [selected]);

  useLayoutEffect(() => {
    measure();
  }, [measure, questions]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    root.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    observer?.observe(root);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      observer?.disconnect();
    };
  }, [measure]);

  const hasSelection = !!selected;
  const gridCols = { gridTemplateColumns: `repeat(${Math.max(columns.length, 1)}, minmax(0, 1fr))` };

  return (
    <div className="rounded-md border bg-muted/30">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 pt-3">
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {hasSelection
            ? "Lines show the pages, services and markets linked to the selected question. They are listed below the stages."
            : "Select a question to highlight the pages, services and markets linked to it, listed below the stages."}
        </p>
        <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <svg width="28" height="6" aria-hidden="true">
              <line x1="0" y1="3" x2="28" y2="3" stroke="currentColor" strokeWidth="2" />
            </svg>
            Verified link
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="28" height="6" aria-hidden="true">
              <line x1="0" y1="3" x2="28" y2="3" stroke="currentColor" strokeWidth="2" strokeDasharray="5 4" />
            </svg>
            Proposed link
          </span>
        </p>
      </div>
      <div className="overflow-x-auto">
        <div ref={rootRef} className="relative min-w-[54rem] p-3 pr-5">
          <div className="grid gap-x-5" style={gridCols} role="group" aria-label="Buyer questions by stage">
            {columns.map(({ stage, questions: items }) => (
              <section key={stage.key} aria-label={`${stage.label}, ${items.length} questions`} className="min-w-0">
                <header
                  className="mb-2 flex items-baseline justify-between gap-2 border-b pb-1.5"
                  title={stage.description ?? undefined}
                >
                  <h3 className="text-sm font-semibold leading-tight">{stage.label}</h3>
                  <span className="text-xs tabular-nums text-muted-foreground">{items.length}</span>
                </header>
                <div data-clip className="max-h-[40rem] space-y-2 overflow-y-auto p-1">
                  {items.length === 0 ? (
                    <p className="px-1 py-2 text-xs text-muted-foreground">No questions</p>
                  ) : (
                    items.map((q) => (
                      <QuestionCard key={q.id} question={q} selected={q.id === selectedId} onSelect={onSelect} />
                    ))
                  )}
                </div>
              </section>
            ))}
          </div>

          {unstaged.length > 0 && (
            <section
              aria-label={`${UNSTAGED_LABEL}, ${unstaged.length} questions`}
              className="mt-4 border-t-2 border-dashed pt-3"
            >
              <header className="mb-2 flex flex-wrap items-baseline gap-x-2">
                <h3 className="text-sm font-semibold">{UNSTAGED_LABEL}</h3>
                <span className="text-xs tabular-nums text-muted-foreground">{unstaged.length}</span>
                <span className="text-xs text-muted-foreground">No stage is recorded for these questions.</span>
              </header>
              <div data-clip className="max-h-[20rem] overflow-y-auto p-1">
                <div className="grid gap-x-5 gap-y-2" style={gridCols}>
                  {unstaged.map((q) => (
                    <QuestionCard key={q.id} question={q} selected={q.id === selectedId} onSelect={onSelect} />
                  ))}
                </div>
              </div>
            </section>
          )}

          {questions.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">No questions match the current filters.</p>
          )}

          <h3 className="sr-only">Linked pages, services and markets</h3>
          {/* Empty track the connector lines run along. */}
          <div ref={busRef} className="mt-3 h-7 border-t" aria-hidden="true" />

          <div className="grid grid-cols-[2fr_1fr_1fr] gap-x-6">
            <section aria-label="Pages" className="min-w-0">
              <h4 className="mb-1.5 pl-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Pages ({lane.pages.length})
              </h4>
              {lane.pages.length === 0 ? (
                <p className="text-xs text-muted-foreground">No linked pages</p>
              ) : (
                <ul className="grid grid-cols-2 gap-x-5 gap-y-2 pl-4">
                  {lane.pages.map((p) => {
                    const link = pageLinks.get(p.id);
                    return (
                      <LinkedItem
                        key={p.id}
                        nodeId={`p:${p.id}`}
                        title={p.title ?? NOT_RECORDED}
                        subtitle={p.url ?? NOT_RECORDED}
                        questionCount={p.questionIds.length}
                        hasSelection={hasSelection}
                        link={link}
                        relationLabel={link ? PAGE_RELATION_LABELS[link.relationType] : undefined}
                      />
                    );
                  })}
                </ul>
              )}
            </section>
            <section aria-label="Services" className="min-w-0">
              <h4 className="mb-1.5 pl-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Services ({lane.services.length})
              </h4>
              {lane.services.length === 0 ? (
                <p className="text-xs text-muted-foreground">No linked services</p>
              ) : (
                <ul className="space-y-2 pl-4">
                  {lane.services.map((s) => (
                    <LinkedItem
                      key={s.id}
                      nodeId={`s:${s.id}`}
                      title={s.name}
                      questionCount={s.questionIds.length}
                      hasSelection={hasSelection}
                      link={serviceLinks.get(s.id)}
                    />
                  ))}
                </ul>
              )}
            </section>
            <section aria-label="Markets" className="min-w-0">
              <h4 className="mb-1.5 pl-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Markets ({lane.markets.length})
              </h4>
              {lane.markets.length === 0 ? (
                <p className="text-xs text-muted-foreground">No linked markets</p>
              ) : (
                <ul className="space-y-2 pl-4">
                  {lane.markets.map((m) => (
                    <LinkedItem
                      key={m.id}
                      nodeId={`m:${m.id}`}
                      title={m.name}
                      questionCount={m.questionIds.length}
                      hasSelection={hasSelection}
                      link={marketLinks.get(m.id)}
                    />
                  ))}
                </ul>
              )}
            </section>
          </div>

          <svg
            aria-hidden="true"
            focusable="false"
            className="pointer-events-none absolute inset-0 h-full w-full text-foreground"
          >
            {lines.map((line) => (
              <path
                key={line.key}
                d={line.d}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.75}
                strokeLinejoin="round"
                strokeDasharray={line.state === "proposed" ? "5 4" : undefined}
                opacity={0.8}
              />
            ))}
          </svg>
        </div>
      </div>
    </div>
  );
}
