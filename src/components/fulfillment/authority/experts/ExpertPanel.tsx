import { useState, type ReactNode } from "react";
import { Ban, CheckCircle2, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  CREDENTIAL_STATUS_LABELS,
  MEMBERSHIP_STATUS_LABELS,
  SAMEAS_LABELS,
  type CredentialRow,
  type MediaFeatureRow,
  type MembershipRow,
} from "@/lib/fulfillment/authority";
import { NOT_RECORDED, formatDate, humanize, labelFrom } from "@/lib/fulfillment/records";
import {
  EVIDENCE_TYPE_LABELS,
  PERMISSION_STATE_LABELS,
  expertVerification,
  mediaCoverageLabel,
  permissionDates,
  permissionState,
  permissionTypeLabel,
  stageLabel,
  type ExpertPermissionRow,
  type ExpertRecord,
} from "@/lib/fulfillment/experts";
import { TonePill, VerificationBadge, type Tone } from "../../shared/badges";
import { DetailPanel, ExternalAddress, Field, Fields, None, Provenance, Section } from "../../shared/DetailPanel";
import { AddButton, EditActions, EditButton, RecordTools } from "../../shared/edit/RecordTools";
import { ProfileForm } from "../AuthorityForms";
import { PitchesView } from "../pitches/PitchesView";
import { ApprovalsLinkCard } from "./ApprovalsLinkCard";
import { ExpertPhotos } from "./ExpertPhotos";
import { InterviewsTab } from "./InterviewsTab";
import { KnowledgeTab } from "./KnowledgeTab";
import {
  CredentialForm,
  ExpertDetailsForm,
  ExpertServicesForm,
  MediaFeatureForm,
  MembershipForm,
  PermissionForm,
  RevokePermissionForm,
} from "./ExpertForms";

const STATE_TONES: Record<string, Tone> = { active: "green", expired: "amber", revoked: "red" };
const STATE_ICONS = { active: CheckCircle2, expired: Clock, revoked: Ban } as const;

/** In force is green, expired is amber, revoked is red. The words carry the meaning. */
export function PermissionStateBadge({ permission }: { permission: ExpertPermissionRow }) {
  const state = permissionState(permission);
  return (
    <TonePill tone={STATE_TONES[state]} icon={STATE_ICONS[state]}>
      {PERMISSION_STATE_LABELS[state]}
    </TonePill>
  );
}

type Dialog =
  | { kind: "details" }
  | { kind: "profile" }
  | { kind: "credential"; row?: CredentialRow }
  | { kind: "membership"; row?: MembershipRow }
  | { kind: "permission"; row?: ExpertPermissionRow }
  | { kind: "revoke"; row: ExpertPermissionRow }
  | { kind: "services" }
  | { kind: "media"; row?: MediaFeatureRow & { service_ids: string[] } };

function Item({ children }: { children: ReactNode }) {
  return <li className="min-w-0 space-y-1.5 rounded-md border p-2">{children}</li>;
}

function ItemHead({ title, badges, actions }: { title: string; badges?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0 space-y-1">
        <p className="break-words text-sm font-medium">{title}</p>
        {badges && <div className="flex flex-wrap items-center gap-1.5">{badges}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
    </div>
  );
}

function SectionHead({ children }: { children?: ReactNode }) {
  return children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null;
}

/**
 * Everything about one expert: profile and bio, public profiles, credentials,
 * memberships, permissions, services and media features. People on the team
 * can add and correct each of them; agents read the same data through the API.
 */
export function ExpertPanel({ expert, onClose }: { expert: ExpertRecord; onClose: () => void }) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [tab, setTab] = useState("profile");
  const close = (open: boolean) => {
    if (!open) setDialog(null);
  };
  const { entity, details } = expert;
  const owner = [entity];

  return (
    <DetailPanel
      eyebrow="Selected expert"
      title={entity.name}
      onClose={onClose}
      badges={
        <>
          <TonePill tone="neutral">{details ? stageLabel(details.onboarding_stage) : "No details yet"}</TonePill>
          <VerificationBadge status={expertVerification(expert)} />
        </>
      }
    >
      {dialog?.kind === "details" && <ExpertDetailsForm expert={expert} onOpenChange={close} />}
      {dialog?.kind === "profile" && <ProfileForm entities={owner} onOpenChange={close} />}
      {dialog?.kind === "credential" && (
        <CredentialForm entities={owner} entityId={entity.id} credential={dialog.row} onOpenChange={close} />
      )}
      {dialog?.kind === "membership" && (
        <MembershipForm entities={owner} entityId={entity.id} membership={dialog.row} onOpenChange={close} />
      )}
      {dialog?.kind === "permission" && <PermissionForm expert={expert} permission={dialog.row} onOpenChange={close} />}
      {dialog?.kind === "revoke" && <RevokePermissionForm expertName={entity.name} permission={dialog.row} onOpenChange={close} />}
      {dialog?.kind === "services" && <ExpertServicesForm expert={expert} onOpenChange={close} />}
      {dialog?.kind === "media" && (
        <MediaFeatureForm
          entities={owner}
          entityId={entity.id}
          feature={dialog.row}
          serviceIds={dialog.row?.service_ids}
          onOpenChange={close}
        />
      )}

      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <div className="-mx-1 overflow-x-auto px-1 [scrollbar-width:thin]">
          <TabsList aria-label="About this expert" className="h-auto w-max min-w-full flex-wrap justify-start gap-1 sm:w-full">
            <TabsTrigger value="profile" className="shrink-0">Profile</TabsTrigger>
            <TabsTrigger value="credentials" className="shrink-0">Credentials & memberships</TabsTrigger>
            <TabsTrigger value="permissions" className="shrink-0">Permissions</TabsTrigger>
            <TabsTrigger value="media" className="shrink-0">Media & photos</TabsTrigger>
            <TabsTrigger value="interviews" className="shrink-0">Interviews</TabsTrigger>
            <TabsTrigger value="knowledge" className="shrink-0">Knowledge</TabsTrigger>
            <TabsTrigger value="pitches" className="shrink-0">Pitches</TabsTrigger>
            <TabsTrigger value="link" className="shrink-0">Approvals link</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="profile" className="mt-0 space-y-6 focus-visible:ring-0">
          <Section title="Profile and bio">
            <SectionHead>
              <EditActions>
                <EditButton label={details ? "Edit profile and bio" : "Add profile and bio"} onClick={() => setDialog({ kind: "details" })} />
              </EditActions>
            </SectionHead>
            <Fields>
              <Field label="Role">{entity.role_title || NOT_RECORDED}</Field>
              <Field label="Status">{humanize(entity.status)}</Field>
              {details ? (
                <>
                  <Field label="Onboarding stage">{stageLabel(details.onboarding_stage)}</Field>
                  <Field label="Client contact">
                    {details.client_contact_id ? (details.client_contact_name ?? "Linked to a client contact") : "Not linked"}
                  </Field>
                  <Field label="Short bio" wide>
                    {details.short_bio || NOT_RECORDED}
                  </Field>
                  <Field label="Long bio" wide>
                    {details.long_bio ? <span className="whitespace-pre-line">{details.long_bio}</span> : NOT_RECORDED}
                  </Field>
                  <Field label="Headshot" wide>
                    {details.headshot_url ? <ExternalAddress url={details.headshot_url} /> : NOT_RECORDED}
                  </Field>
                  <Field label="Preferred topics" wide>
                    {details.preferred_topics.length > 0 ? details.preferred_topics.join(", ") : NOT_RECORDED}
                  </Field>
                  <Field label="Availability" wide>
                    {details.availability_notes || NOT_RECORDED}
                  </Field>
                </>
              ) : null}
            </Fields>
            {!details && <None>No details have been recorded for this expert yet: no bio, headshot, topics or onboarding stage.</None>}
            {details && <Provenance record={details} />}
            {details && (
              <RecordTools
                recordType="expert_details"
                recordId={details.id}
                status={details.verification_status}
                lastVerifiedAt={details.last_verified_at}
              />
            )}
          </Section>
          <Section title={`Profiles (${expert.profiles.length})`}>
            <SectionHead>
              <AddButton label="Add profile" onClick={() => setDialog({ kind: "profile" })} />
            </SectionHead>
            {expert.profiles.length === 0 ? (
              <None>No public profiles have been recorded for this expert.</None>
            ) : (
              <ul className="space-y-2">
                {expert.profiles.map((p) => (
                  <Item key={p.id}>
                    <ItemHead
                      title={p.platform_name}
                      badges={
                        <>
                          <TonePill>{humanize(p.profile_type)}</TonePill>
                          <VerificationBadge status={p.verification_status} />
                        </>
                      }
                    />
                    <p className="text-sm">
                      <ExternalAddress url={p.profile_url} />
                    </p>
                    <p className="text-xs text-muted-foreground">{labelFrom(SAMEAS_LABELS, p.sameas_eligibility)}</p>
                  </Item>
                ))}
              </ul>
            )}
          </Section>
          <Section title={`Services (${expert.services.length})`}>
            <SectionHead>
              <EditActions>
                <EditButton label="Set services" onClick={() => setDialog({ kind: "services" })} />
              </EditActions>
            </SectionHead>
            {expert.services.length === 0 ? (
              <None>This expert has not been linked to any of the client&apos;s services.</None>
            ) : (
              <ul className="flex flex-wrap gap-1.5" aria-label="Services this expert speaks to">
                {expert.services.map((s) => (
                  <li key={s.id}>
                    <TonePill>{s.name}</TonePill>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </TabsContent>
        <TabsContent value="credentials" className="mt-0 space-y-6 focus-visible:ring-0">
          <Section title={`Credentials (${expert.credentials.length})`}>
            <SectionHead>
              <AddButton label="Add credential" onClick={() => setDialog({ kind: "credential" })} />
            </SectionHead>
            {expert.credentials.length === 0 ? (
              <None>No awards, licences or certifications have been recorded for this expert.</None>
            ) : (
              <ul className="space-y-2">
                {expert.credentials.map((c) => (
                  <Item key={c.id}>
                    <ItemHead
                      title={c.credential_name}
                      badges={
                        <>
                          <TonePill>{labelFrom(CREDENTIAL_STATUS_LABELS, c.credential_status)}</TonePill>
                          <VerificationBadge status={c.verification_status} />
                        </>
                      }
                      actions={<EditButton label={`Edit credential ${c.credential_name}`} short="Edit" onClick={() => setDialog({ kind: "credential", row: c })} />}
                    />
                    <p className="text-sm text-muted-foreground">
                      {humanize(c.credential_type)} from {c.issuer}
                      {c.expiry_date ? `, expires ${formatDate(c.expiry_date)}` : ", no expiry recorded"}
                    </p>
                    <p className="text-sm">{c.evidence_url ? <ExternalAddress url={c.evidence_url} label="Evidence" /> : <span className="text-muted-foreground">No evidence link</span>}</p>
                  </Item>
                ))}
              </ul>
            )}
          </Section>
          <Section title={`Memberships (${expert.memberships.length})`}>
            <SectionHead>
              <AddButton label="Add membership" onClick={() => setDialog({ kind: "membership" })} />
            </SectionHead>
            {expert.memberships.length === 0 ? (
              <None>No memberships or partnerships have been recorded for this expert.</None>
            ) : (
              <ul className="space-y-2">
                {expert.memberships.map((m) => (
                  <Item key={m.id}>
                    <ItemHead
                      title={m.organization}
                      badges={
                        <>
                          <TonePill>{labelFrom(MEMBERSHIP_STATUS_LABELS, m.membership_status)}</TonePill>
                          <VerificationBadge status={m.verification_status} />
                        </>
                      }
                      actions={<EditButton label={`Edit membership ${m.organization}`} short="Edit" onClick={() => setDialog({ kind: "membership", row: m })} />}
                    />
                    <p className="text-sm text-muted-foreground">{humanize(m.relationship_type)}</p>
                  </Item>
                ))}
              </ul>
            )}
          </Section>
        </TabsContent>
        <TabsContent value="permissions" className="mt-0 space-y-6 focus-visible:ring-0">
          <Section title={`Permissions (${expert.counts.permissionsActive} in force of ${expert.permissions.length})`}>
            <p className="text-sm text-muted-foreground">
              What this expert has allowed, with the evidence. Only a person on the team records or revokes one. A permission counts only
              while it is in force: not revoked, started and not past its end date.
            </p>
            <SectionHead>
              <AddButton label="Record permission" onClick={() => setDialog({ kind: "permission" })} />
            </SectionHead>
            {expert.permissions.length === 0 ? (
              <None>No permissions have been recorded. Until one is, assume the expert has not allowed it.</None>
            ) : (
              <ul className="space-y-2">
                {expert.permissions.map((p) => (
                  <Item key={p.id}>
                    <ItemHead
                      title={permissionTypeLabel(p.permission_type)}
                      badges={<PermissionStateBadge permission={p} />}
                      actions={
                        permissionState(p) === "revoked" ? undefined : (
                          <EditActions>
                            <EditButton label={`Edit permission ${permissionTypeLabel(p.permission_type)}`} short="Edit" onClick={() => setDialog({ kind: "permission", row: p })} />
                            <Button type="button" size="sm" variant="outline" onClick={() => setDialog({ kind: "revoke", row: p })}>
                              Revoke {permissionTypeLabel(p.permission_type).toLowerCase()}
                            </Button>
                          </EditActions>
                        )
                      }
                    />
                    <p className="text-sm text-muted-foreground">{permissionDates(p)}</p>
                    {p.scope_note && <p className="break-words text-sm">{p.scope_note}</p>}
                    <p className="text-sm">
                      {labelFrom(EVIDENCE_TYPE_LABELS, p.evidence_type)}
                      {p.evidence_url && (
                        <>
                          {": "}
                          <ExternalAddress url={p.evidence_url} label="Evidence" />
                        </>
                      )}
                    </p>
                    {p.revoked_reason && <p className="text-sm text-muted-foreground">Revoked because: {p.revoked_reason}</p>}
                  </Item>
                ))}
              </ul>
            )}
          </Section>
        </TabsContent>
        <TabsContent value="media" className="mt-0 space-y-6 focus-visible:ring-0">
          <ExpertPhotos images={expert.images} expertName={entity.name} />
          <Section title={`Media features (${expert.mediaFeatures.length})`}>
            <SectionHead>
              <AddButton label="Add media feature" onClick={() => setDialog({ kind: "media" })} />
            </SectionHead>
            {expert.mediaFeatures.length === 0 ? (
              <None>No media coverage has been recorded for this expert.</None>
            ) : (
              <ul className="space-y-2">
                {expert.mediaFeatures.map((m) => (
                  <Item key={m.id}>
                    <ItemHead
                      title={m.publication}
                      badges={
                        <>
                          <TonePill>{mediaCoverageLabel(m.coverage_type)}</TonePill>
                          <VerificationBadge status={m.verification_status} />
                        </>
                      }
                      actions={<EditButton label={`Edit media feature ${m.publication}`} short="Edit" onClick={() => setDialog({ kind: "media", row: m })} />}
                    />
                    <p className="text-sm text-muted-foreground">{m.published_date ? formatDate(m.published_date) : "No publish date"}</p>
                    <p className="text-sm">
                      <ExternalAddress url={m.feature_url} />
                    </p>
                  </Item>
                ))}
              </ul>
            )}
          </Section>
        </TabsContent>
        <TabsContent value="interviews" className="mt-0 focus-visible:ring-0">
          <InterviewsTab clientId={expert.entity.client_id} entityId={expert.entity.id} />
        </TabsContent>
        <TabsContent value="knowledge" className="mt-0 focus-visible:ring-0">
          <KnowledgeTab clientId={expert.entity.client_id} entityId={expert.entity.id} />
        </TabsContent>
        <TabsContent value="pitches" className="mt-0 space-y-6 focus-visible:ring-0">
          <Section title="Pitches">
            <PitchesView clientId={expert.entity.client_id} entityId={expert.entity.id} />
          </Section>
        </TabsContent>
        <TabsContent value="link" className="mt-0 space-y-6 focus-visible:ring-0">
          <ApprovalsLinkCard entityId={entity.id} expertName={entity.name} />
        </TabsContent>
      </Tabs>
    </DetailPanel>
  );
}
