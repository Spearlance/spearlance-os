import { useState } from "react";
import { z } from "zod";
import { Activity, Archive, Info, Lightbulb, PauseCircle, Pencil, Plus, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  changedValues,
  expectedVersion,
  filledValues,
  optionalText,
  optionalUrl,
  options,
  requiredUrl,
  splitLines,
} from "@/lib/fulfillment/edits";
import {
  MONITORED_SITES_NOTICE,
  MONITORING_STATES,
  MONITORING_STATE_LABELS,
  SITE_PLATFORMS,
  SITE_PLATFORM_LABELS,
  monitoringStateLabel,
  sitePlatformLabel,
  type MonitoredSite,
} from "@/lib/fulfillment/website";
import { TonePill, type Tone } from "../shared/badges";
import { None, Section } from "../shared/DetailPanel";
import { EditDialog } from "../shared/edit/EditDialog";
import type { FieldSpec } from "../shared/edit/fields";
import { useEditScope } from "../shared/edit/scope";

const STATE_STYLES: Record<string, { tone: Tone; icon: LucideIcon; reports: string }> = {
  proposed: { tone: "dashed", icon: Lightbulb, reports: "Reports are refused until a person makes it active." },
  active: { tone: "sky", icon: Activity, reports: "Accepts health reports." },
  paused: { tone: "amber", icon: PauseCircle, reports: "Reports are refused while it is paused." },
  retired: { tone: "neutral", icon: Archive, reports: "Reports are refused." },
};

export function MonitoringStateBadge({ state }: { state: string }) {
  const style = STATE_STYLES[state] ?? STATE_STYLES.proposed;
  return (
    <span data-monitoring-state={state}>
      <TonePill tone={style.tone} icon={style.icon} className={state === "proposed" ? "italic" : undefined}>
        {monitoringStateLabel(state)}
      </TonePill>
      <span className="mt-0.5 block text-xs text-muted-foreground">{style.reports}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Form                                                                */
/* ------------------------------------------------------------------ */

const MAX_HOSTS = 10;

function isSiteRoot(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return (url.protocol === "http:" || url.protocol === "https:") && url.pathname === "/" && !url.search && !url.username && !url.password;
  } catch {
    return false;
  }
}

const siteSchema = z.object({
  site_url: requiredUrl.refine(isSiteRoot, "Enter the site's main address only, for example https://www.example.com/. No page path."),
  platform: z.string(),
  platform_site_id: optionalText(200),
  alternate_hosts: z
    .string()
    .refine((v) => splitLines(v).length <= MAX_HOSTS, `List ${MAX_HOSTS} hosts or fewer.`)
    .refine((v) => splitLines(v).every((h) => h.length >= 3 && h.length <= 300), "Each host must be 3 to 300 characters."),
  monitoring_state: z.string(),
  notes: optionalText(2000),
  data_source: optionalText(120),
  source_url: optionalUrl,
});
type SiteValues = z.infer<typeof siteSchema>;

const SITE_FIELDS: FieldSpec<SiteValues>[] = [
  {
    name: "site_url",
    label: "Canonical address",
    kind: "url",
    max: 2000,
    wide: true,
    placeholder: "https://www.example.com/",
    description: "The one address this website is known by. Its www or non-www twin always counts as the same site.",
  },
  { name: "platform", label: "Platform", kind: "select", options: options(SITE_PLATFORMS, SITE_PLATFORM_LABELS) },
  {
    name: "platform_site_id",
    label: "Platform site id",
    kind: "text",
    max: 200,
    description: "The site's id at the platform. An id, never a password or key.",
  },
  {
    name: "alternate_hosts",
    label: "Alternate hosts",
    kind: "textarea",
    rows: 3,
    description: "Other host names that are legitimately this same site, one on each line. A redirect to any other host counts as a failure.",
  },
  {
    name: "monitoring_state",
    label: "Monitoring state",
    kind: "select",
    options: options(MONITORING_STATES, MONITORING_STATE_LABELS),
    wide: true,
    description:
      "Only an active site accepts health reports. Only a person can make a site active. This is a record: it does not start, stop or schedule any monitoring.",
  },
  { name: "notes", label: "Notes", kind: "textarea", max: 2000, rows: 2 },
  { name: "data_source", label: "Where this came from", kind: "text", max: 120 },
  { name: "source_url", label: "Evidence link", kind: "url", max: 2000 },
];

/** Records which website belongs to the client, or corrects that record. It starts no monitoring. */
export function MonitoredSiteForm({ onOpenChange, site }: { onOpenChange: (open: boolean) => void; site?: MonitoredSite }) {
  const [opened] = useState(site);
  const [initial] = useState<SiteValues>(() => ({
    site_url: site?.siteUrl ?? "",
    platform: site?.platform ?? "unknown",
    platform_site_id: site?.platformSiteId ?? "",
    alternate_hosts: (site?.alternateHosts ?? []).join("\n"),
    monitoring_state: site?.monitoringState ?? "proposed",
    notes: site?.notes ?? "",
    data_source: site?.dataSource ?? "",
    source_url: site?.sourceUrl ?? "",
  }));

  const toInput = (values: SiteValues) => {
    if (!opened) {
      const { alternate_hosts, ...rest } = values;
      const hosts = splitLines(alternate_hosts);
      return { ...filledValues(rest), ...(hosts.length > 0 ? { alternate_hosts: hosts } : {}) };
    }
    const { alternate_hosts, ...changes } = changedValues(initial, values);
    // These two cannot be cleared, only replaced.
    if (changes.data_source === "") delete changes.data_source;
    if (changes.source_url === "") delete changes.source_url;
    const before = splitLines(initial.alternate_hosts);
    const after = splitLines(values.alternate_hosts);
    const input = {
      ...changes,
      ...(alternate_hosts !== undefined && before.join("\n") !== after.join("\n") ? { alternate_hosts: after } : {}),
    };
    if (Object.keys(input).length === 0) return null;
    return { site_id: opened.id, ...input, ...expectedVersion(opened.updatedAt) };
  };

  return (
    <EditDialog
      open
      onOpenChange={onOpenChange}
      title={opened ? "Edit monitored website" : "Add monitored website"}
      description="This is a record of which website belongs to this client. Saving it does not start, stop or schedule any monitoring, and does not mark the record as verified."
      operation="save_monitored_site"
      schema={siteSchema}
      defaultValues={initial}
      fields={SITE_FIELDS}
      toInput={toInput}
      caution="One website is one monitored site. Never put a password, key or token in any field."
      saved={opened ? "Monitored website saved. No monitoring was started or stopped." : "Website recorded. No monitoring was started."}
      submitLabel={opened ? "Save changes" : "Add website"}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Section                                                             */
/* ------------------------------------------------------------------ */

const cellClass = "px-3 py-2 align-top text-sm";
const headClass = "h-10 whitespace-nowrap px-3";
type Editing = { site?: MonitoredSite } | null;

/**
 * The websites recorded for monitoring for this client. `sites` is undefined
 * when the list could not be loaded.
 */
export function MonitoredSites({ sites }: { sites: MonitoredSite[] | undefined }) {
  const { canEdit } = useEditScope();
  const [editing, setEditing] = useState<Editing>(null);

  return (
    <Section title="Monitored websites">
      <p className="flex items-start gap-2 rounded-md border bg-card p-3 text-sm">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span>{MONITORED_SITES_NOTICE}</span>
      </p>

      {sites === undefined ? (
        <None>The list of monitored websites could not be loaded.</None>
      ) : (
        <>
          {canEdit && (
            <Button size="sm" variant="outline" onClick={() => setEditing({})}>
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Add website
            </Button>
          )}
          {sites.length === 0 ? (
            <None>
              No website is recorded for monitoring for this client. Until one is recorded and made active, no monitor can
              report on it.
            </None>
          ) : (
            <div className="min-w-0 overflow-x-auto rounded-md border">
              <Table>
                <caption className="sr-only">Websites recorded for monitoring</caption>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col" className={headClass}>Canonical address</TableHead>
                    <TableHead scope="col" className={headClass}>Platform</TableHead>
                    <TableHead scope="col" className={headClass}>Platform site id</TableHead>
                    <TableHead scope="col" className={headClass}>Alternate hosts</TableHead>
                    <TableHead scope="col" className={headClass}>Monitoring state</TableHead>
                    {canEdit && (
                      <TableHead scope="col" className={headClass}>
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sites.map((site) => (
                    <TableRow key={site.id} data-testid={`monitored-site-${site.id}`}>
                      <th scope="row" className={`${cellClass} break-all text-left font-medium`}>{site.siteUrl}</th>
                      <TableCell className={cellClass}>{sitePlatformLabel(site.platform)}</TableCell>
                      <TableCell className={`${cellClass} break-all`}>
                        {site.platformSiteId ?? <span className="text-muted-foreground">Not recorded</span>}
                      </TableCell>
                      <TableCell className={`${cellClass} break-all`}>
                        {site.alternateHosts.length > 0 ? site.alternateHosts.join(", ") : <span className="text-muted-foreground">None</span>}
                      </TableCell>
                      <TableCell className={cellClass}>
                        <MonitoringStateBadge state={site.monitoringState} />
                      </TableCell>
                      {canEdit && (
                        <TableCell className={cellClass}>
                          <Button size="sm" variant="ghost" className="h-8 px-2" onClick={() => setEditing({ site })} aria-label={`Edit ${site.siteUrl}`}>
                            <Pencil className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      )}

      {editing && <MonitoredSiteForm site={editing.site} onOpenChange={(open) => !open && setEditing(null)} />}
    </Section>
  );
}
