import { useEffect, useRef, type ReactNode } from "react";
import { ExternalLink, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NOT_RECORDED, formatDate, safeHttpUrl } from "@/lib/fulfillment/records";
import { formatDateTime } from "@/lib/fulfillment/work";
import { VerificationBadge } from "./badges";

interface Props {
  /** Small line above the title, for example "Selected keyword". */
  eyebrow: string;
  title: string;
  badges?: ReactNode;
  closeLabel?: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Read-only detail card shown beside or below a table, in the same style as
 * the Buyer Question Map detail. When it opens, focus moves to its title so a
 * keyboard or screen reader user lands on what they asked for.
 */
export function DetailPanel({ eyebrow, title, badges, closeLabel = "Close details", onClose, children }: Props) {
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <p className="text-xs text-muted-foreground">{eyebrow}</p>
            <CardTitle
              ref={titleRef}
              tabIndex={-1}
              className="break-words text-base leading-snug rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {title}
            </CardTitle>
            {badges && <div className="flex flex-wrap items-center gap-1.5">{badges}</div>}
          </div>
          <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={onClose} aria-label={closeLabel}>
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">{children}</CardContent>
    </Card>
  );
}

export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2 min-w-0" : "min-w-0"}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm">{children}</dd>
    </div>
  );
}

export function Fields({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-2 gap-3">{children}</dl>;
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0 space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

export const None = ({ children }: { children: ReactNode }) => (
  <p className="text-sm text-muted-foreground">{children}</p>
);

/** A link that opens in a new tab, or plain text when the address is not a web address. */
export function ExternalAddress({ url, label }: { url: string | null | undefined; label?: string }) {
  const href = safeHttpUrl(url);
  if (!url) return <>{NOT_RECORDED}</>;
  if (!href) return <span className="break-all">{url}</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex max-w-full items-start gap-1 break-all text-primary underline underline-offset-2"
    >
      <span className="min-w-0">{label ?? url}</span>
      <ExternalLink className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

export interface ProvenanceLike {
  data_source?: string | null;
  source_url?: string | null;
  first_discovered_on?: string | null;
  last_verified_at?: string | null;
  verification_status?: string | null;
}

/** Where a record came from and how far it has been checked. */
export function Provenance({ record }: { record: ProvenanceLike }) {
  return (
    <Section title="Where this came from">
      <Fields>
        <Field label="Verification">
          <VerificationBadge status={record.verification_status} />
        </Field>
        <Field label="Last verified">
          {record.last_verified_at ? formatDateTime(record.last_verified_at) : "Never"}
        </Field>
        <Field label="Data source">{record.data_source || NOT_RECORDED}</Field>
        <Field label="First recorded">{formatDate(record.first_discovered_on)}</Field>
        {record.source_url !== undefined && (
          <Field label="Source link" wide>
            <ExternalAddress url={record.source_url} />
          </Field>
        )}
      </Fields>
    </Section>
  );
}
