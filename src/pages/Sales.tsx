import { useEffect, useRef, useState } from "react";
import { Navigate } from "react-router-dom";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCheck,
  ChevronRight,
  ExternalLink,
  Lock,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useFeatureFlags } from "@/contexts/FeatureFlagContext";
import "./Sales.css";

type State = "pending" | "approved" | "hold";
type Draft = {
  id: string;
  updated_at: string;
  company: string;
  expert: string;
  market: string;
  email: string;
  expert_url: string;
  evidence: string;
  credentials: string;
  recommendation: string;
  review_state: State;
  review_reason: string;
  address_checked: boolean;
};
const db = supabase as SupabaseClient;
const titles = {
  pending: "To review",
  approved: "Approved",
  hold: "On hold",
  all: "All drafts",
};
const fields =
  "id,updated_at,company,expert,market,email,expert_url,evidence,credentials,recommendation,review_state,review_reason,address_checked";
const batch = (r: Draft) =>
  r.evidence.match(/^PT7-(\d{4}-\d{2}-\d{2})/)?.[1] || "Undated";
const displayDate = (day: string) =>
  day === "Undated"
    ? day
    : new Date(day + "T12:00:00Z").toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      });

export default function Sales() {
  const { isLoading, isEnabled } = useFeatureFlags();
  const [owner, setOwner] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, s) => {
      if (alive)
        setOwner((prev) =>
          s && (prev === null || prev === s.user.id) ? prev : "",
        );
    });
    async function check() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return "";
      const { data } = await db
        .from("sales_reviewers")
        .select("user_id")
        .eq("user_id", user.id)
        .maybeSingle();
      return data?.user_id === user.id ? user.id : "";
    }
    check()
      .catch(() => "")
      .then((id) => {
        if (alive) setOwner((prev) => (prev === null ? id : prev));
      });
    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, []);
  if (isLoading || owner === null) return <p role="status">Checking access…</p>;
  if (!owner || !isEnabled("outbound_sales"))
    return <Navigate replace to="/" />;
  return <Queue key={owner} />;
}

function Queue() {
  const [rows, setRows] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [reload, refresh] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<State | "all">("pending");
  const [date, setDate] = useState("");
  const [term, setTerm] = useState("");
  const panel = useRef<HTMLElement>(null);
  const [id, select] = useState("");
  useEffect(() => {
    if (id && window.matchMedia("(max-width:999px)").matches)
      panel.current?.scrollIntoView({ block: "start" });
  }, [id]);
  const [editing, edit] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    let active = true;
    async function fetchQueue() {
      setLoading(true);
      setError("");
      setNotice("");
      const all: Draft[] = [];
      for (let start = 0; ; start += 200) {
        const { data, error } = await db
          .from("sales_prospects")
          .select(fields)
          .eq("stage", "research")
          .like("evidence", "PT7-%")
          .order("id")
          .range(start, start + 199);
        if (error || !data) throw Error();
        all.push(...(data as Draft[]));
        if (data.length < 200) break;
      }
      if (!active) return;
      all.sort((a, b) => a.company.localeCompare(b.company));
      setRows(all);
      setDate((d) =>
        all.some((r) => batch(r) === d) ? d : all.map(batch).sort().pop() || "",
      );
      select("");
      setConfirm(false);
    }
    fetchQueue()
      .catch(() => {
        if (active) {
          setRows([]);
          setError("Could not load drafts. Refresh to try again.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reload]);
  const days = [...new Set(rows.map(batch))].sort().reverse();
  const group = rows.filter((r) => batch(r) === date);
  const visible = group.filter(
    (r) =>
      (filter === "all" || r.review_state === filter) &&
      [r.expert, r.email, r.company, r.market]
        .join(" ")
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
  );
  const current = visible.find((r) => r.id === id);
  const index = current ? visible.indexOf(current) : -1;
  const disabled = saving || editing !== null;
  const choose = (next = "") => {
    select(next);
    setConfirm(false);
    setNotice("");
    setError("");
  };
  async function decide(items: Draft[], decision: State) {
    if (saving || !items.length) return;
    setSaving(true);
    setError("");
    setNotice("");
    setConfirm(false);
    const ids = new Set(items.map((r) => r.id));
    try {
      const { data, error } = await db.rpc("review_sales_copy", {
        batch: items.map(({ id, updated_at }) => ({ id, updated_at })),
        decision,
      });
      if (error || data !== items.length) throw Error();
      const res = await db
        .from("sales_prospects")
        .select(fields)
        .in("id", [...ids]);
      if (res.error || res.data?.length !== items.length) throw Error();
      const changed = res.data as Draft[];
      setRows((old) => old.map((r) => changed.find((c) => c.id === r.id) || r));
      select(
        items.length === 1 && current && filter !== "all"
          ? (visible[index + 1] || visible[index - 1])?.id || ""
          : "",
      );
      setNotice(
        decision === "approved"
          ? items.length + " approved. Nothing sent."
          : decision === "hold"
            ? "Draft placed on hold."
            : "Returned to review.",
      );
    } catch {
      setError("The queue may have changed. Refresh to check saved decisions.");
    } finally {
      setSaving(false);
    }
  }
  async function saveDraft(r: Draft) {
    if (!editing || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { data, error } = await db
        .from("sales_prospects")
        .update({ recommendation: editing.trim() })
        .eq("id", r.id)
        .eq("updated_at", r.updated_at)
        .eq("stage", "research")
        .select(fields)
        .single();
      if (!data || error) throw Error();
      setRows((prev) => prev.map((t) => (t.id === r.id ? (data as Draft) : t)));
      edit(null);
      setNotice("Saved as a draft.");
    } catch {
      setError("Could not save. Copy your edits before refreshing.");
    } finally {
      setSaving(false);
    }
  }
  const status = (
    <div aria-live="polite">
      {error ? (
        <p className="sq-warn">{error}</p>
      ) : notice ? (
        <p className="sq-good">{notice}</p>
      ) : null}
    </div>
  );
  const sources = current
    ? [
        ...new Set(
          [
            current.expert_url,
            ...(current.evidence.match(/https:\/\/[^\s|]+/g) || []),
          ].filter((s) => /^https:\/\/[\w.-]+\//i.test(s)),
        ),
      ]
    : [];
  return (
    <section className={"sales-queue" + (current ? " sq-open" : "")}>
      <div className="sq-head">
        <div>
          <h2>Outbound</h2>
          <p>Physical therapy · Verified Expert</p>
        </div>
        <div className="sq-row">
          <span className="sq-badge">
            <Lock size={13} />
            Sending off
          </span>
          <button
            aria-label="Refresh drafts"
            disabled={disabled || loading}
            onClick={() => refresh((n) => n + 1)}
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </div>
      <div className="sq-layout">
        <aside>
          <div className="sq-row sq-between">
            <select
              aria-label="Batch date"
              value={date}
              disabled={disabled}
              onChange={(e) => {
                setDate(e.target.value);
                choose();
                setTerm("");
                setFilter("pending");
              }}
            >
              {days.map((d) => (
                <option key={d} value={d}>
                  {displayDate(d)}
                </option>
              ))}
            </select>
            <span>{group.length} drafts</span>
          </div>
          <div className="sq-stats">
            {(["pending", "approved", "hold", "all"] as const).map((f) => (
              <button
                key={f}
                disabled={disabled}
                aria-pressed={filter === f}
                onClick={() => {
                  setFilter(f);
                  choose();
                }}
              >
                <b>
                  {f === "all"
                    ? group.length
                    : group.filter((t) => t.review_state === f).length}
                </b>
                {titles[f]}
              </button>
            ))}
          </div>
          <label className="sq-find">
            <Search size={17} />
            <input
              type="search"
              placeholder="Search name, clinic, city or email"
              aria-label="Search drafts"
              disabled={disabled}
              value={term}
              onChange={(e) => {
                setTerm(e.target.value);
                choose();
              }}
            />
          </label>
          <div className="sq-status">{status}</div>
          {loading ? (
            <p role="status">Loading drafts…</p>
          ) : (
            <>
              {filter === "pending" &&
                visible.length > 1 &&
                visible.length <= 100 && (
                  <div className="sq-bulk">
                    {confirm ? (
                      <>
                        <p>
                          Approve these {visible.length} drafts? This includes
                          every matching draft in this batch. Sending stays off.
                          Refund terms are still pending.
                        </p>
                        <div className="sq-row">
                          <button onClick={() => setConfirm(false)}>
                            Cancel
                          </button>
                          <button
                            className="sq-primary"
                            disabled={disabled}
                            onClick={() => decide(visible, "approved")}
                          >
                            Confirm {visible.length}
                          </button>
                        </div>
                      </>
                    ) : (
                      <button
                        disabled={disabled}
                        onClick={() => {
                          choose();
                          setConfirm(true);
                        }}
                      >
                        <CheckCheck size={17} />
                        Approve {visible.length} {term ? "matching " : ""}drafts
                      </button>
                    )}
                  </div>
                )}
              <div className="sq-list">
                {visible.map((r) => (
                  <button
                    className="sq-person"
                    aria-pressed={r.id === id}
                    key={r.id}
                    disabled={disabled}
                    onClick={() => choose(r.id)}
                  >
                    <span className="sq-avatar">
                      {r.expert
                        .split(/\s+/)
                        .filter(Boolean)
                        .filter((_, i, a) => i === 0 || i === a.length - 1)
                        .map((t) => t[0])
                        .join("") || "?"}
                    </span>
                    <span className="sq-copy">
                      <strong>{r.expert || r.company}</strong>
                      <span>{r.company}</span>
                      <small>
                        {r.market} · {titles[r.review_state]}
                      </small>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                ))}
                {!visible.length && !error && (
                  <p>{term ? "No matches in this view." : "No drafts here."}</p>
                )}
              </div>
            </>
          )}
        </aside>
        {current ? (
          <article ref={panel} key={current.id}>
            <div className="sq-row sq-between">
              <button disabled={disabled} onClick={() => choose()}>
                <ArrowLeft size={16} />
                Queue
              </button>
              <div className="sq-row">
                <span>
                  {index + 1} of {visible.length}
                </span>
                <button
                  aria-label="Previous"
                  disabled={disabled || index === 0}
                  onClick={() => choose(visible[index - 1].id)}
                >
                  <ArrowLeft size={16} />
                </button>
                <button
                  aria-label="Next"
                  disabled={disabled || index + 1 === visible.length}
                  onClick={() => choose(visible[index + 1].id)}
                >
                  <ArrowRight size={16} />
                </button>
              </div>
            </div>
            {status}
            <h3>{current.expert}</h3>
            <p>
              {current.company} · {current.market}
            </p>
            <div className="sq-email">
              {current.email || "Direct address needed"}
            </div>
            <p>{current.credentials}</p>
            <div className="sq-row sq-links">
              {sources.map((url, i) => (
                <a key={url} href={url} rel="noreferrer" target="_blank">
                  {i ? "Source " + (i + 1) : "View profile"}
                  <ExternalLink size={13} />
                </a>
              ))}
            </div>
            {current.review_reason ? (
              <p className="sq-warn">{current.review_reason}</p>
            ) : current.address_checked ? (
              <p className="sq-checked">
                <ShieldCheck size={16} />
                Email verified · {titles[current.review_state]}
              </p>
            ) : (
              <p className="sq-warn">Address needs review</p>
            )}
            <details>
              <summary>Research notes</summary>
              <p>{current.evidence}</p>
            </details>
            {editing !== null ? (
              <>
                <textarea
                  aria-label="Edit subject and body"
                  value={editing}
                  onChange={(e) => edit(e.target.value)}
                  disabled={saving}
                />
                <div className="sq-row">
                  <button disabled={saving} onClick={() => edit(null)}>
                    Cancel
                  </button>
                  <button
                    className="sq-primary"
                    disabled={saving || !editing.trim()}
                    onClick={() => saveDraft(current)}
                  >
                    Save draft
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="sq-message">
                  <div className="sq-row sq-between">
                    <strong>{current.recommendation.split("\n")[0]}</strong>
                    {current.review_state === "pending" && (
                      <button
                        disabled={saving}
                        aria-label="Edit draft"
                        onClick={() => {
                          setConfirm(false);
                          edit(current.recommendation);
                        }}
                      >
                        <Pencil size={15} />
                      </button>
                    )}
                  </div>
                  <div>
                    {current.recommendation
                      .split("\n")
                      .slice(1)
                      .join("\n")
                      .trim()}
                  </div>
                </div>
                <p className="sq-disclaimer">
                  Approval saves the copy only. The refund terms still need
                  confirmation before sending.
                </p>
                {!current.review_reason && current.address_checked && (
                  <div className="sq-actions sq-row">
                    {current.review_state === "pending" ? (
                      <>
                        <button
                          disabled={saving}
                          onClick={() => decide([current], "hold")}
                        >
                          Hold
                        </button>
                        <button
                          className="sq-primary"
                          disabled={saving}
                          onClick={() => decide([current], "approved")}
                        >
                          <Check size={17} />
                          Approve draft
                        </button>
                      </>
                    ) : (
                      <button
                        disabled={saving}
                        onClick={() => decide([current], "pending")}
                      >
                        Return to review
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </article>
        ) : (
          <article className="sq-empty">
            <ShieldCheck size={35} />
            <h3>Review your outreach</h3>
            <p>
              Select a practice to check the contact, sources and exact email.
            </p>
            <p>
              Approval saves the draft only. No one is enrolled or emailed. The
              90-day guarantee still needs terms.
            </p>
          </article>
        )}
      </div>
    </section>
  );
}
