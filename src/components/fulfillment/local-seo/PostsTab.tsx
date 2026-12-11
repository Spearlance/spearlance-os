import { useId, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Plus } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Form } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useSaveGbpPost, useSetGbpPostState, type RecordRefs } from "@/hooks/useLocalSeo";
import { NOTE_MAX, newRecordKey, pageOptions } from "@/lib/fulfillment/localAdsForms";
import {
  CTA_TYPES,
  POST_ACTION_LABELS,
  POST_CONTENT_MAX,
  POST_STATES,
  POST_TYPES,
  canEditPost,
  ctaTypeLabel,
  postFormDefaults,
  postFormSchema,
  postInput,
  postStateInput,
  postStateLabel,
  postTransitions,
  postTypeLabel,
  publishedFormSchema,
  type GbpPost,
  type GbpProfile,
  type PostFormValues,
  type PostState,
  type PublishedFormValues,
} from "@/lib/fulfillment/localSeo";
import { todayISO } from "@/lib/fulfillment/modules";
import { ALL, formatDate } from "@/lib/fulfillment/records";
import { formatDateTime, fulfillmentErrorMessage } from "@/lib/fulfillment/work";
import { ExternalAddress, Field, Fields } from "../shared/DetailPanel";
import { EmptyCard } from "../shared/states";
import { InlineError } from "../work/badges";
import { PostStateBadge } from "./badges";
import { FormActions, FormCard, FormGrid, PageLinks, SelectField, TextAreaField, TextField, selectClass } from "./common";

interface Props {
  clientId: string | undefined;
  posts: GbpPost[];
  profiles: GbpProfile[];
  refs: RecordRefs | undefined;
}

const typeOptions = POST_TYPES.map((value) => ({ value, label: postTypeLabel(value) }));
const ctaOptions = CTA_TYPES.map((value) => ({ value, label: ctaTypeLabel(value) }));

export function PostForm({
  clientId,
  post,
  profiles,
  refs,
  onDone,
}: {
  clientId: string | undefined;
  post: GbpPost | null;
  profiles: GbpProfile[];
  refs: RecordRefs | undefined;
  onDone: () => void;
}) {
  // Made once per opened form, so pressing Save twice cannot create two drafts.
  const [recordKey] = useState(() => post?.record_key ?? newRecordKey("gbp-post"));
  const save = useSaveGbpPost(clientId);
  const form = useForm<PostFormValues>({
    resolver: zodResolver(postFormSchema),
    defaultValues: postFormDefaults(post, profiles),
    mode: "onTouched",
  });
  const busy = save.isPending;
  const title = post ? "Edit post draft" : "Write a post draft";
  const length = form.watch("gbp_post_content").length;

  const submit = (values: PostFormValues) => {
    if (!clientId || busy) return;
    save.mutate(postInput(clientId, recordKey, values), {
      onSuccess: (result) => {
        toast.success(result.created ? "Draft saved." : result.changed ? "Draft updated." : "Nothing needed to change.");
        onDone();
      },
    });
  };

  return (
    <FormCard
      title={title}
      note={
        post && post.state !== "draft"
          ? "Saving a change puts this post back to draft, so it is reviewed again. Nothing is sent to Google."
          : "This saves a draft for a person to review. Nothing is sent to Google."
      }
    >
      <Form {...form}>
        <form onSubmit={form.handleSubmit(submit)} aria-label={title} className="min-w-0 space-y-4" noValidate>
          <SelectField
            control={form.control}
            name="gbp_profile_id"
            label="Business Profile"
            options={[{ value: "", label: "Choose a profile" }, ...profiles.map((p) => ({ value: p.id, label: p.business_name }))]}
            disabled={busy || !!post}
          />
          <TextAreaField
            control={form.control}
            name="gbp_post_content"
            label="Post text"
            description={`${length.toLocaleString("en-US")} of ${POST_CONTENT_MAX.toLocaleString("en-US")} characters.`}
            rows={6}
            maxLength={POST_CONTENT_MAX}
            disabled={busy}
          />
          <FormGrid>
            <SelectField control={form.control} name="post_type" label="Post type" options={typeOptions} disabled={busy} />
            <SelectField control={form.control} name="cta_type" label="Button (optional)" options={ctaOptions} emptyLabel="No button" disabled={busy} />
            <TextField control={form.control} name="cta_url" label="Where the button goes (optional)" type="url" disabled={busy} />
            {refs && (
              <SelectField
                control={form.control}
                name="landing_page_id"
                label="Page the post points to (optional)"
                options={pageOptions(refs.pages)}
                emptyLabel="No page"
                disabled={busy}
              />
            )}
          </FormGrid>
          <TextAreaField
            control={form.control}
            name="evidence_notes"
            label="Why this post, and what it is based on (optional)"
            rows={3}
            maxLength={NOTE_MAX}
            disabled={busy}
          />
          <FormActions saveLabel={post ? "Save draft" : "Save as draft"} pending={busy} error={save.isError ? save.error : null} onCancel={onDone} />
        </form>
      </Form>
    </FormCard>
  );
}

const SUCCESS: Record<PostState, string> = {
  draft: "Post moved back to draft.",
  ready_for_review: "Post sent for review.",
  approved: "Post approved. Nothing was published.",
  rejected: "Post rejected.",
  published: "Recorded as published. Nothing was sent to Google.",
};

/** The form a person fills in after they have published the post on Google themselves. */
function PublishedForm({
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  pending: boolean;
  error: unknown;
  onSubmit: (values: PublishedFormValues) => void;
  onCancel: () => void;
}) {
  const form = useForm<PublishedFormValues>({
    resolver: zodResolver(publishedFormSchema),
    defaultValues: { published_url: "", published_date: todayISO(), gbp_post_id: "", note: "" },
    mode: "onTouched",
  });
  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        aria-label="Record that this post was published"
        className="min-w-0 space-y-4 rounded-md border bg-muted/30 p-3"
        noValidate
      >
        <p className="text-sm">
          Use this after you have published the post on Google yourself. It only records that fact; it does not publish
          anything.
        </p>
        <FormGrid>
          <TextField
            control={form.control}
            name="published_url"
            label="Address of the live post"
            type="url"
            placeholder="https://"
            disabled={pending}
            className="sm:col-span-2"
          />
          <TextField control={form.control} name="published_date" label="Date published" type="date" disabled={pending} />
          <TextField control={form.control} name="gbp_post_id" label="Google post id (optional)" maxLength={300} disabled={pending} />
        </FormGrid>
        <TextAreaField control={form.control} name="note" label="Note (optional)" rows={2} maxLength={NOTE_MAX} disabled={pending} />
        <FormActions saveLabel="Record as published" pending={pending} error={error} onCancel={onCancel} />
      </form>
    </Form>
  );
}

function PostCard({
  clientId,
  post,
  profileName,
  refs,
  onEdit,
}: {
  clientId: string | undefined;
  post: GbpPost;
  profileName: string | undefined;
  refs: RecordRefs | undefined;
  onEdit: () => void;
}) {
  const noteId = useId();
  const setState = useSetGbpPostState(clientId);
  // The step waiting for a note or for the published details, if any.
  const [asking, setAsking] = useState<PostState | null>(null);
  const [note, setNote] = useState("");
  const busy = setState.isPending;
  const actions = postTransitions(post.state);

  const move = (state: PostState, extra: { note?: string; published?: PublishedFormValues } = {}) => {
    if (!clientId || busy) return;
    setState.mutate(postStateInput(clientId, post.id, state, extra), {
      onSuccess: (result) => {
        toast.success(result.changed ? SUCCESS[state] : "Nothing needed to change.");
        setAsking(null);
        setNote("");
      },
    });
  };

  const start = (state: PostState) => {
    setState.reset();
    if (state === "approved" || state === "rejected" || state === "published") {
      setNote("");
      setAsking(state);
    } else {
      setAsking(null);
      move(state);
    }
  };

  const heading = `${postStateLabel(post.state)} post${profileName ? ` for ${profileName}` : ""}`;

  return (
    <li>
      <Card>
        <CardContent className="space-y-3 pt-6">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="sr-only">{heading}</h3>
            <PostStateBadge state={post.state} />
            <span className="text-sm text-muted-foreground">
              {postTypeLabel(post.post_type ?? "update")}
              {profileName ? ` · ${profileName}` : ""} · Updated {formatDateTime(post.updated_at)}
            </span>
          </div>
          <p className="whitespace-pre-wrap break-words text-sm">{post.gbp_post_content}</p>
          <Fields>
            {post.cta_type && (
              <Field label="Button">
                {ctaTypeLabel(post.cta_type)}
                {post.cta_url && (
                  <>
                    {": "}
                    <ExternalAddress url={post.cta_url} />
                  </>
                )}
              </Field>
            )}
            {post.landing_page_id && (
              <Field label="Points to">
                <PageLinks ids={[post.landing_page_id]} pages={refs?.pages} />
              </Field>
            )}
            {post.evidence_notes && (
              <Field label="Notes" wide>
                {post.evidence_notes}
              </Field>
            )}
            {post.decision_note && (
              <Field label="Decision note" wide>
                {post.decision_note}
              </Field>
            )}
            {post.state === "published" && (
              <>
                <Field label="Recorded as published on">{formatDate(post.published_date)}</Field>
                <Field label="Live post">
                  <ExternalAddress url={post.published_url} />
                </Field>
              </>
            )}
          </Fields>
          {post.state === "published" && (
            <p className="text-xs text-muted-foreground">A person published this post on Google and recorded it here.</p>
          )}

          {(actions.length > 0 || canEditPost(post.state)) && asking === null && (
            <div className="flex flex-wrap gap-2" role="group" aria-label={`Actions for this ${postStateLabel(post.state).toLowerCase()} post`}>
              {canEditPost(post.state) && (
                <Button size="sm" variant="outline" onClick={onEdit} disabled={busy}>
                  Edit
                </Button>
              )}
              {actions.map((state) => (
                <Button
                  key={state}
                  size="sm"
                  variant={state === "approved" || state === "ready_for_review" || state === "published" ? "default" : "outline"}
                  onClick={() => start(state)}
                  disabled={busy}
                >
                  {busy && setState.variables?.state === state && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  {POST_ACTION_LABELS[state]}
                </Button>
              ))}
            </div>
          )}

          {(asking === "approved" || asking === "rejected") && (
            <div className="space-y-3 rounded-md border bg-muted/30 p-3">
              <p className="text-sm">
                {asking === "approved"
                  ? "Approving records that this text is cleared to post. It does not publish anything: a person posts it on Google themselves."
                  : "Rejecting records that this text should not be posted."}
              </p>
              <div className="space-y-1.5">
                <Label htmlFor={noteId}>Note (optional)</Label>
                <Textarea id={noteId} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={NOTE_MAX} disabled={busy} />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant={asking === "approved" ? "default" : "destructive"} onClick={() => move(asking, { note })} disabled={busy}>
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                  {asking === "approved" ? "Yes, approve" : "Yes, reject"}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setAsking(null)} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {asking === "published" && (
            <PublishedForm
              pending={busy}
              error={setState.isError ? setState.error : null}
              onSubmit={(published) => move("published", { published })}
              onCancel={() => {
                setState.reset();
                setAsking(null);
              }}
            />
          )}

          {setState.isError && asking !== "published" && <InlineError message={fulfillmentErrorMessage(setState.error)} />}
        </CardContent>
      </Card>
    </li>
  );
}

export function PostsTab({ clientId, posts, profiles, refs }: Props) {
  const filterId = useId();
  const [filter, setFilter] = useState<string>(ALL);
  const [editing, setEditing] = useState<GbpPost | "new" | null>(null);

  const names = new Map(profiles.map((p) => [p.id, p.business_name]));
  const counts = new Map<string, number>();
  for (const post of posts) counts.set(post.state, (counts.get(post.state) ?? 0) + 1);
  const visible = filter === ALL ? posts : posts.filter((p) => p.state === filter);

  return (
    <div className="space-y-4">
      {editing ? (
        <PostForm
          key={editing === "new" ? "new" : editing.id}
          clientId={clientId}
          post={editing === "new" ? null : editing}
          profiles={profiles}
          refs={refs}
          onDone={() => setEditing(null)}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" onClick={() => setEditing("new")} disabled={profiles.length === 0}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Write a post draft
          </Button>
          {profiles.length === 0 && (
            <span className="text-sm text-muted-foreground">Add a Business Profile record first; a post belongs to a profile.</span>
          )}
          {posts.length > 0 && (
            <div className="flex items-center gap-2 sm:ml-auto">
              <Label htmlFor={filterId} className="whitespace-nowrap">
                Show
              </Label>
              <select id={filterId} value={filter} onChange={(e) => setFilter(e.target.value)} className={`${selectClass} h-9 w-56 py-1`}>
                <option value={ALL}>All posts ({posts.length})</option>
                {POST_STATES.map((state) => (
                  <option key={state} value={state}>
                    {postStateLabel(state)} ({counts.get(state) ?? 0})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {posts.length === 0 ? (
        <EmptyCard>
          No posts are recorded for this client yet. Post drafts will appear here with their review state: draft, ready
          for review, approved, published or rejected. Nothing is posted to Google from here, and live collection is
          not connected yet.
        </EmptyCard>
      ) : visible.length === 0 ? (
        <EmptyCard>No posts are {postStateLabel(filter).toLowerCase()} right now.</EmptyCard>
      ) : (
        <ul aria-label="Posts" className="space-y-3">
          {visible.map((post) => (
            <PostCard
              key={post.id}
              clientId={clientId}
              post={post}
              profileName={names.get(post.gbp_profile_id)}
              refs={refs}
              onEdit={() => setEditing(post)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
