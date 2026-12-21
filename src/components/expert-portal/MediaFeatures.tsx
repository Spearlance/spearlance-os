import { ArrowUpRight, Newspaper, type LucideIcon } from "lucide-react";
import { COVERAGE_LABELS, safeHref, type PortalMediaFeature } from "@/lib/expertPortal";

export function ExpertSource({ icon: Icon, title, detail, url }: {
  icon: LucideIcon;
  title: string;
  detail: string;
  url?: string;
}) {
  const href = url && safeHref(url);
  const content = <>
    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-[#0a7548]">
      <Icon className="h-5 w-5" aria-hidden />
    </span>
    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
      <span className="block font-medium text-[#10231d]">{title}</span>
      <span className="block text-sm text-stone-600">{detail}</span>
    </span>
  </>;
  const style = "flex min-h-14 items-center gap-3 rounded-lg py-3";
  return (
    <li>
      {href ? (
        <a className={style + " hover:bg-emerald-50/60"} href={href} target="_blank"
          aria-label={`${title}, ${detail}. Opens in a new tab`} rel="noopener noreferrer nofollow">
          {content}
          <ArrowUpRight className="h-5 w-5 shrink-0 text-[#0a7548]" aria-hidden />
        </a>
      ) : <div className={style}>{content}</div>}
    </li>
  );
}

/** The same public article, podcast and interview rows on either side of the portal. */
export function MediaFeatures({ features }: { features: PortalMediaFeature[] }) {
  return (
    <ul className="divide-y divide-[#e1e7e3]">
      {features.map((m, i) => (
        <ExpertSource key={i} icon={Newspaper} title={m.publication} url={m.feature_url}
          detail={[COVERAGE_LABELS[m.coverage_type] ?? m.coverage_type, m.published_date].filter(Boolean).join(", ")} />
      ))}
    </ul>
  );
}
