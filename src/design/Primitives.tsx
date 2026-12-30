import type { ButtonHTMLAttributes, ReactNode } from "react";
import "./system.css";

export function Panel({ children, className = "", label }: {
  children: ReactNode; className?: string; label?: string;
}) {
  return <section className={`sl-panel ${className}`} aria-label={label}>{children}</section>;
}

export function Button({ kind = "primary", className = "", ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "primary" | "quiet" }) {
  return <button type="button" className={`sl-btn ${className}`} data-kind={kind} {...props} />;
}

// For counts where an increase is desirable. With no baseline, omit the change.
// A zero baseline supports an absolute difference, never a percentage.
export function CountChange({ value, previous }: { value: number; previous?: number }) {
  if (previous == null) return null;
  const delta = value - previous;
  const direction = delta > 0 ? "up" : delta < 0 ? "down" : "flat";
  const change = previous ? (Math.abs(delta) / previous).toLocaleString("en-US", {
    style: "percent", maximumFractionDigits: 1,
  }) : delta.toLocaleString("en-US");
  return <span className="sl-change" data-direction={direction}>
    {delta === 0 ? "No change" : <>
      <span aria-hidden>{delta > 0 ? "↗ " : "↘ "}</span>
      <span className="sl-sr">{delta > 0 ? "Up " : "Down "}</span>{change}
    </>}
  </span>;
}
