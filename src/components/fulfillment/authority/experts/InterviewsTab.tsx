import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, FileAudio, FileText, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useFulfillmentMutation, fulfillmentClientQueryKey } from "@/hooks/useFulfillmentEdits";
import { callFulfillmentApi } from "@/hooks/useTaskLifecycle";
import { useInterview, useInterviews } from "@/hooks/useInterviews";
import { editError } from "@/lib/fulfillment/edits";
import {
  INTERVIEW_FORMATS, INTERVIEW_STATUSES, MAX_MEDIA_BYTES, MAX_TRANSCRIPT_CHARS, MEDIA_ACCEPT, MEDIA_MIMES, MEDIA_RETENTION_DAYS,
  TRANSCRIPT_ACCEPT, TRANSCRIPT_SOURCE_LABELS, cleanCaptions, formatBytes, labelIn, retentionLine, transcriptStatusLabel, type InterviewRow,
} from "@/lib/fulfillment/interviews";
import { formatDate } from "@/lib/fulfillment/records";
import { TonePill } from "../../shared/badges";
import { None, Section } from "../../shared/DetailPanel";
import { AddButton, EditButton } from "../../shared/edit/RecordTools";
import { useEditScope } from "../../shared/edit/scope";
import { ErrorCard, LoadingCard } from "../../shared/states";

const iso = (d: Date) => d.toISOString().slice(0, 10);

/* ---------------------------------------------------------------------------------------------- */
/* Add or edit an interview                                                                        */
/* ---------------------------------------------------------------------------------------------- */

function InterviewForm({ entityId, interview, onDone }: { entityId: string; interview?: InterviewRow; onDone: () => void }) {
  const { clientId } = useEditScope();
  const save = useFulfillmentMutation<{ interview: InterviewRow }>(clientId, "save_expert_interview");
  const detail = useInterview(clientId, interview?.id ?? null);
  const [title, setTitle] = useState(interview?.title ?? "");
  const [date, setDate] = useState(interview?.interview_date ?? iso(new Date()));
  const [format, setFormat] = useState(interview?.format ?? "call");
  const [status, setStatus] = useState(interview?.status ?? "completed");
  const [by, setBy] = useState(interview?.interviewer_name ?? "");
  const [topics, setTopics] = useState((interview?.topics ?? []).join(", "));
  const [notes, setNotes] = useState<string | null>(null);
  const notesValue = notes ?? detail.data?.notes ?? "";
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    setError(null);
    const body: Record<string, unknown> = {
      entity_id: entityId, title: title.trim(), format, status, interviewer_name: by.trim(),
      topics: topics.split(",").map((t) => t.trim()).filter(Boolean),
    };
    if (date) body.interview_date = date; else if (interview?.interview_date) body.clear_interview_date = true;
    if (interview) { body.interview_id = interview.id; body.expected_updated_at = interview.updated_at; }
    if (notes !== null) body.notes = notes.trim();
    save.mutate(body, {
      onSuccess: () => { toast.success(interview ? "Interview saved." : "Interview added."); onDone(); },
      onError: (e) => setError(editError(e).message),
    });
  };

  return (
    <form className="space-y-3 rounded-lg border bg-muted/30 p-3" aria-label={interview ? "Edit interview" : "Add an interview"} onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="iv-title">Title</Label>
          <Input id="iv-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} placeholder="Interview about kitchen permits" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="iv-date">Interview date</Label>
          <Input id="iv-date" type="date" value={date ?? ""} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="iv-by">Interviewer</Label>
          <Input id="iv-by" value={by} onChange={(e) => setBy(e.target.value)} maxLength={200} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="iv-format">Format</Label>
          <Select value={format} onValueChange={setFormat}>
            <SelectTrigger id="iv-format"><SelectValue /></SelectTrigger>
            <SelectContent>{INTERVIEW_FORMATS.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="iv-status">Status</Label>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger id="iv-status"><SelectValue /></SelectTrigger>
            <SelectContent>{INTERVIEW_STATUSES.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="iv-topics">Topics (separated by commas)</Label>
          <Input id="iv-topics" value={topics} onChange={(e) => setTopics(e.target.value)} placeholder="permits, roofing" />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="iv-notes">Our notes (team only, never shown to the expert or to agents)</Label>
          <Textarea id="iv-notes" rows={3} value={notesValue} onChange={(e) => setNotes(e.target.value)} maxLength={10000} />
        </div>
      </div>
      {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={save.isPending || title.trim() === ""}>{interview ? "Save interview" : "Add interview"}</Button>
        <Button type="button" size="sm" variant="outline" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}

/* ---------------------------------------------------------------------------------------------- */
/* One interview opened: transcript and recording                                                  */
/* ---------------------------------------------------------------------------------------------- */

function InterviewDetail({ interview, onClose }: { interview: InterviewRow; onClose: () => void }) {
  const { clientId } = useEditScope();
  const queryClient = useQueryClient();
  const detail = useInterview(clientId, interview.id);
  const live = detail.data ?? interview;
  const setTranscript = useFulfillmentMutation(clientId, "set_interview_transcript");
  const remove = useFulfillmentMutation(clientId, "remove_interview_media");
  const [text, setText] = useState("");
  const [source, setSource] = useState<"pasted" | "uploaded_file">("pasted");
  const [replacing, setReplacing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const textFile = useRef<HTMLInputElement>(null);
  const mediaFile = useRef<HTMLInputElement>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: fulfillmentClientQueryKey(clientId) });

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!/\.(txt|vtt|srt|md)$/i.test(file.name)) { setError("Choose a .txt, .vtt, .srt or .md file. For audio or video, use the recording box below."); return; }
    if (file.size > 3 * 1024 * 1024) { setError("That file is too large for a transcript. The limit is 500,000 characters."); return; }
    const cleaned = cleanCaptions(file.name, await file.text());
    if (cleaned.length > MAX_TRANSCRIPT_CHARS) { setError(`That transcript is ${cleaned.length.toLocaleString()} characters. The limit is ${MAX_TRANSCRIPT_CHARS.toLocaleString()}.`); return; }
    setText(cleaned);
    setSource("uploaded_file");
  };

  const saveTranscript = () => {
    setError(null);
    setTranscript.mutate({ interview_id: interview.id, transcript: text.trim(), source }, {
      onSuccess: () => { toast.success("Transcript saved."); setText(""); setReplacing(false); },
      onError: (e) => setError(editError(e).message),
    });
  };

  const uploadMedia = async (file: File | undefined) => {
    if (!file || !clientId) return;
    setMediaError(null);
    const mime = file.type || (/\.mp3$/i.test(file.name) ? "audio/mpeg" : /\.m4a$/i.test(file.name) ? "audio/mp4" : /\.mov$/i.test(file.name) ? "video/quicktime" : "");
    if (!MEDIA_MIMES.includes(mime)) { setMediaError("That file type is not accepted. Use mp3, m4a, wav, webm, ogg, aac, mp4 or mov."); return; }
    if (file.size > MAX_MEDIA_BYTES) { setMediaError("That recording is larger than 500 MB."); return; }
    setUploading(true);
    try {
      const begun = await callFulfillmentApi<{ upload_url: string }>("begin_interview_media_upload", { client_id: clientId, interview_id: interview.id, mime_type: mime, size_bytes: file.size });
      const put = await fetch(begun.upload_url, { method: "PUT", headers: { "Content-Type": mime }, body: file });
      if (!put.ok) throw new Error("The upload did not finish. Please try again.");
      await callFulfillmentApi("confirm_interview_media_upload", { client_id: clientId, interview_id: interview.id });
      toast.success("Recording stored.");
      await refresh();
    } catch (e) {
      const err = editError(e);
      setMediaError(err.code === "APPROVAL_REQUIRED"
        ? "This expert has not given permission to be recorded, so nothing was stored. Record their interview permission first (Permissions tab). You can still paste notes or a transcript."
        : err.message);
      await refresh();
    } finally {
      setUploading(false);
      if (mediaFile.current) mediaFile.current.value = "";
    }
  };

  const listen = async () => {
    setMediaError(null);
    try {
      const out = await callFulfillmentApi<{ url: string }>("get_interview_media_url", { client_id: clientId as string, interview_id: interview.id });
      window.open(out.url, "_blank", "noopener,noreferrer");
    } catch (e) { setMediaError(editError(e).message); }
  };

  const line = retentionLine(live, formatDate);
  const hasTranscript = live.transcript_status === "ready";

  return (
    <div className="space-y-4 rounded-lg border p-3" role="region" aria-label={`Interview ${live.title}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-words text-sm font-semibold">{live.title}</p>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>Close interview</Button>
      </div>

      <Section title="Transcript">
        {detail.isLoading ? (
          <LoadingCard label="Loading the transcript" />
        ) : hasTranscript && !replacing ? (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              {live.transcript_chars.toLocaleString()} characters. Source: {TRANSCRIPT_SOURCE_LABELS[live.transcript_source ?? ""] ?? "Not recorded"}.
            </p>
            <pre tabIndex={0} aria-label="Transcript text" className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-background p-3 font-sans text-sm leading-relaxed">{live.transcript_text}</pre>
            <Button type="button" size="sm" variant="outline" onClick={() => setReplacing(true)}>Replace the transcript</Button>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              {live.transcript_status === "awaiting_transcription"
                ? "A recording is stored and waiting for a transcript. Nothing is transcribed automatically: paste the text from any tool, or upload a text file."
                : "Paste the transcript or notes from any tool, or upload a text file (.txt, .vtt, .srt or .md). The text is kept."}
            </p>
            <Label htmlFor={`tr-${interview.id}`}>Transcript text</Label>
            <Textarea id={`tr-${interview.id}`} rows={8} value={text} onChange={(e) => { setText(e.target.value); setSource("pasted"); }} maxLength={MAX_TRANSCRIPT_CHARS} />
            <p className="text-xs text-muted-foreground">{text.length.toLocaleString()} of {MAX_TRANSCRIPT_CHARS.toLocaleString()} characters</p>
            <input ref={textFile} type="file" accept={TRANSCRIPT_ACCEPT} className="sr-only" aria-label="Upload a transcript text file" onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ""; }} />
            {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={setTranscript.isPending || text.trim() === ""} onClick={saveTranscript}>Save transcript</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => textFile.current?.click()}><FileText className="mr-1.5 h-4 w-4" aria-hidden="true" />Upload a text file</Button>
              {replacing && <Button type="button" size="sm" variant="ghost" onClick={() => { setReplacing(false); setText(""); }}>Cancel</Button>}
            </div>
          </div>
        )}
      </Section>

      <Section title="Recording">
        {line && (
          <p className={`flex gap-2 text-sm ${live.media_expired ? "font-medium text-amber-800 dark:text-amber-300" : "text-muted-foreground"}`}>
            {live.media_expired && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
            {line}
          </p>
        )}
        {live.has_media && (
          <p className="text-sm">{live.media_mime?.startsWith("video") ? "Video" : "Audio"} recording stored{live.media_bytes ? ` (${formatBytes(live.media_bytes)})` : ""}.</p>
        )}
        {!live.has_media && !line && (
          <p className="text-sm text-muted-foreground">
            No recording. Audio and video are deleted after {MEDIA_RETENTION_DAYS} days; transcripts are kept. A recording can only be stored if the expert has given permission to record interviews.
          </p>
        )}
        <input ref={mediaFile} type="file" accept={MEDIA_ACCEPT} className="sr-only" aria-label="Upload an audio or video recording" onChange={(e) => void uploadMedia(e.target.files?.[0])} />
        {mediaError && <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">{mediaError}</p>}
        <div className="flex flex-wrap gap-2">
          {!live.has_media && (
            <Button type="button" size="sm" variant="outline" disabled={uploading} onClick={() => mediaFile.current?.click()}>
              <FileAudio className="mr-1.5 h-4 w-4" aria-hidden="true" />{uploading ? "Uploading..." : "Upload audio or video"}
            </Button>
          )}
          {live.has_media && <Button type="button" size="sm" variant="outline" onClick={listen}>Listen (opens a short-lived link)</Button>}
          {live.has_media && (
            <Button type="button" size="sm" variant="outline" disabled={remove.isPending}
              onClick={() => remove.mutate({ interview_id: interview.id }, { onSuccess: () => toast.success("Recording removed."), onError: (e) => setMediaError(editError(e).message) })}>
              <Trash2 className="mr-1.5 h-4 w-4" aria-hidden="true" />Remove the recording now
            </Button>
          )}
        </div>
      </Section>
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------- */
/* The tab                                                                                         */
/* ---------------------------------------------------------------------------------------------- */

export function InterviewsTab({ clientId, entityId }: { clientId: string; entityId: string }) {
  const { canEdit } = useEditScope();
  const { data, isLoading, isError, refetch, isFetching } = useInterviews(clientId, entityId);
  const purge = useFulfillmentMutation<{ purged: number; file_delete_failed: number }>(clientId, "purge_expired_interview_media");
  const [form, setForm] = useState<{ row?: InterviewRow } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  if (isLoading) return <LoadingCard label="Loading the interviews" />;
  if (isError || !data) return <ErrorCard title="The interviews could not be loaded." onRetry={() => refetch()} retrying={isFetching} />;

  const expired = data.filter((i) => i.media_expired).length;
  const opened = data.find((i) => i.id === openId) ?? null;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Interviews with this expert. Keep the transcript from any tool here. Audio and video are deleted after {MEDIA_RETENTION_DAYS} days; the transcript stays.
        Agents assigned to this client can read transcripts and propose statements from them, but only people can store recordings.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {canEdit && <AddButton label="Add interview" onClick={() => { setForm({}); setOpenId(null); }} />}
        {canEdit && expired > 0 && (
          <Button type="button" size="sm" variant="outline" disabled={purge.isPending}
            onClick={() => purge.mutate({}, { onSuccess: (r) => toast.success(`${(r as { purged?: number }).purged ?? 0} expired recording${(r as { purged?: number }).purged === 1 ? "" : "s"} removed.`), onError: (e) => toast.error(editError(e).message) })}>
            Remove expired audio ({expired})
          </Button>
        )}
      </div>
      {canEdit && !form && expired === 0 && data.some((i) => i.has_media) && (
        <p className="text-xs text-muted-foreground">No recording is past its date. When one is, a button here removes it.</p>
      )}

      {form && <InterviewForm entityId={entityId} interview={form.row} onDone={() => setForm(null)} />}

      {data.length === 0 && !form ? (
        <None>No interviews have been recorded for this expert yet. Add one, then paste or upload its transcript.</None>
      ) : (
        <ul className="space-y-2" aria-label="Interviews">
          {data.map((i) => {
            const kc = i.knowledge_counts;
            const line = retentionLine(i, formatDate);
            return (
              <li key={i.id} className="min-w-0 space-y-1.5 rounded-md border p-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <p className="break-words text-sm font-medium">{i.title}</p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <TonePill>{labelIn(INTERVIEW_FORMATS, i.format)}</TonePill>
                      <TonePill tone={i.status === "cancelled" ? "dashed" : "neutral"}>{labelIn(INTERVIEW_STATUSES, i.status)}</TonePill>
                      <TonePill tone={i.transcript_status === "ready" ? "green" : i.transcript_status === "awaiting_transcription" ? "amber" : "neutral"}>{transcriptStatusLabel(i.transcript_status)}</TonePill>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button type="button" size="sm" variant={openId === i.id ? "secondary" : "outline"} aria-label={`Open interview ${i.title}`} onClick={() => { setOpenId(openId === i.id ? null : i.id); setForm(null); }}>
                      {openId === i.id ? "Close" : "Open"}
                    </Button>
                    {canEdit && <EditButton label={`Edit interview ${i.title}`} short="Edit" onClick={() => { setForm({ row: i }); setOpenId(null); }} />}
                  </div>
                </div>
                <p className="text-sm text-muted-foreground">
                  {i.interview_date ? formatDate(i.interview_date) : "No date"}
                  {i.interviewer_name ? `, by ${i.interviewer_name}` : ""}
                  {i.transcript_chars > 0 ? `, ${i.transcript_chars.toLocaleString()} characters` : ""}
                  {i.topics.length > 0 ? `. Topics: ${i.topics.join(", ")}` : ""}
                </p>
                {kc && kc.total > 0 && (
                  <p className="text-sm text-muted-foreground">
                    {kc.total} statement{kc.total === 1 ? "" : "s"}: {kc.proposed} proposed, {kc.waiting_expert} waiting for the expert, {kc.usable} usable{kc.rejected ? `, ${kc.rejected} rejected` : ""}.
                  </p>
                )}
                {line && <p className={`text-sm ${i.media_expired ? "font-medium text-amber-800 dark:text-amber-300" : "text-muted-foreground"}`}>{line}</p>}
                {opened?.id === i.id && <InterviewDetail interview={i} onClose={() => setOpenId(null)} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
