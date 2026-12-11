import { useRef, useState } from "react";
import { Check, Crown, Images, Loader2, Plus, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { Call, PortalImage, PortalProfile } from "@/lib/expertPortal";
import { IMAGE_ACCEPT, MAX_IMAGES, ImageProblem, describeImageProblem, prepareImage, uploadPrepared } from "@/lib/expertPortalImages";
import { Empty, Field, ReviewBadge, Status, describeError, primaryButton, secondaryButton, textareaClass } from "./ui";

interface QueueItem {
  key: number;
  name: string;
  state: "waiting" | "working" | "done" | "error";
  message?: string;
}

function EditPhoto({ image, name, call, onProfile, onClose }: {
  image: PortalImage; name: string; call: Call; onProfile: (p: PortalProfile) => void; onClose: () => void;
}) {
  const [caption, setCaption] = useState(image.caption ?? "");
  const [alt, setAlt] = useState(image.alt_text ?? "");
  const [busy, setBusy] = useState<null | "save" | "main" | "remove">(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const run = async (what: "save" | "main" | "remove", fn: () => Promise<{ profile: PortalProfile }>) => {
    setBusy(what);
    setError(null);
    try {
      onProfile((await fn()).profile);
      onClose();
    } catch (e) {
      setError(describeError(e));
      setBusy(null);
    }
  };
  const save = () => run("save", () => call("update_image", { image_id: image.id, caption: caption.trim(), alt_text: alt.trim() }));
  const makeMain = () => run("main", () => call("update_image", { image_id: image.id, make_main: true }));
  const remove = () => run("remove", () => call("remove_image", { image_id: image.id }));

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto rounded-2xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Photo details</DialogTitle>
          <DialogDescription>Add a caption and a short description. Your Spearlance team reviews every change.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {image.url && (
            <img src={image.url} alt={image.alt_text || `Photo of ${name}`} referrerPolicy="no-referrer" className="mx-auto max-h-40 w-auto max-w-full rounded-xl object-contain ring-1 ring-stone-200" />
          )}
          <Field id="photo-caption" label="Caption" hint={`Shown with the photo. ${caption.length} / 300`}>
            <Textarea id="photo-caption" className={textareaClass} rows={2} maxLength={300} value={caption} onChange={(e) => setCaption(e.target.value)} aria-describedby="photo-caption-hint" />
          </Field>
          <Field id="photo-alt" label="Describe the photo" hint={`For people who cannot see it, for example: "Sam on a roof with a safety harness". ${alt.length} / 300`}>
            <Textarea id="photo-alt" className={textareaClass} rows={2} maxLength={300} value={alt} onChange={(e) => setAlt(e.target.value)} aria-describedby="photo-alt-hint" />
          </Field>
          <Status error={error} saved={false} />
          <div className="grid gap-2 sm:grid-cols-2">
            {image.kind !== "main" && (
              <Button type="button" variant="outline" className={secondaryButton} onClick={makeMain} disabled={busy !== null}>
                <Crown className="mr-2 h-4 w-4" aria-hidden="true" />
                {busy === "main" ? "Changing..." : "Make main photo"}
              </Button>
            )}
            {!confirmRemove && (
              <Button type="button" variant="ghost" className="h-11 text-red-700 hover:bg-red-50 hover:text-red-800" onClick={() => setConfirmRemove(true)} disabled={busy !== null}>
                <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                Remove photo
              </Button>
            )}
          </div>
          {confirmRemove && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3">
              <span className="text-sm text-red-900">Remove this photo?</span>
              <Button type="button" size="sm" className="h-9 bg-red-700 text-white hover:bg-red-800" onClick={remove} disabled={busy !== null}>
                {busy === "remove" ? "Removing..." : "Yes, remove it"}
              </Button>
              <Button type="button" size="sm" variant="outline" className="h-9 bg-white" onClick={() => setConfirmRemove(false)}>Keep it</Button>
            </div>
          )}
        </div>
        <DialogFooter className="sticky bottom-0 -mx-6 -mb-6 gap-2 border-t border-stone-200 bg-white px-6 py-4 sm:gap-2">
          <Button type="button" variant="outline" className={secondaryButton} onClick={onClose}>Cancel</Button>
          <Button type="button" className={primaryButton} onClick={save} disabled={busy !== null}>{busy === "save" ? "Saving..." : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** All of the expert's photos: the main one first, then the rest, with upload (several at a time) and per-photo editing. */
export function Gallery({ profile, call, onProfile }: { profile: PortalProfile; call: Call; onProfile: (p: PortalProfile) => void }) {
  const images = profile.images ?? [];
  const input = useRef<HTMLInputElement>(null);
  const keyRef = useRef(0);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [working, setWorking] = useState(false);
  const [editing, setEditing] = useState<PortalImage | null>(null);
  const name = profile.expert.name;
  const room = MAX_IMAGES - images.length;

  const update = (key: number, patch: Partial<QueueItem>) => setQueue((q) => q.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  const addFiles = async (files: File[]) => {
    if (files.length === 0 || working) return;
    const items: QueueItem[] = files.map((f) => ({ key: ++keyRef.current, name: f.name, state: "waiting" }));
    setQueue(items);
    setWorking(true);
    let remaining = room;
    for (let i = 0; i < files.length; i++) {
      const { key } = items[i];
      if (remaining <= 0) { update(key, { state: "error", message: describeImageProblem("limit") }); continue; }
      update(key, { state: "working" });
      try {
        const prepared = await prepareImage(files[i]);
        onProfile(await uploadPrepared(prepared, "additional", call));
        remaining -= 1;
        update(key, { state: "done" });
      } catch (e) {
        update(key, { state: "error", message: e instanceof ImageProblem ? describeImageProblem(e.reason) : describeError(e) });
      }
    }
    setWorking(false);
  };

  const label = (img: PortalImage) => img.caption || img.alt_text || (img.kind === "main" ? "Main photo" : "Photo");

  return (
    <div className="space-y-5">
      <input
        ref={input}
        type="file"
        multiple
        accept={IMAGE_ACCEPT}
        aria-label="Photo files"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => { void addFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }}
      />
      {images.length === 0 ? (
        <Empty icon={Images} title="No photos yet">
          Add photos of your work, your team or yourself. They help us show who you are when we introduce you.
        </Empty>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4" aria-label="Your photos">
          {images.map((img) => (
            <li key={img.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-stone-200 bg-white">
              <div className="relative aspect-square bg-stone-100">
                {img.url ? (
                  <img src={img.url} alt={img.alt_text || `Photo of ${name}`} loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-stone-600">Not available</div>
                )}
                {img.kind === "main" && (
                  <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-[#0d1f16] px-2.5 py-1 text-xs font-medium text-white shadow">
                    <Crown className="h-3.5 w-3.5 text-[#19e06e]" aria-hidden="true" />
                    Main photo
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col gap-2 p-3">
                <p className="line-clamp-2 min-h-[2.5rem] break-words text-sm text-stone-800">{img.caption || <span className="text-stone-600">No caption yet</span>}</p>
                <ReviewBadge review={img.review} />
                <Button type="button" variant="outline" className={`${secondaryButton} mt-auto h-10 w-full`} onClick={() => setEditing(img)} aria-label={`Edit details for ${label(img)}`}>
                  Edit details
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" className={primaryButton} onClick={() => input.current?.click()} disabled={working || room <= 0}>
          <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
          {working ? "Uploading..." : "Add photos"}
        </Button>
        <p className="text-sm text-stone-600">{images.length} of {MAX_IMAGES} photos. JPG, PNG or WebP, up to 10 MB each.</p>
      </div>

      {queue.length > 0 && (
        <ul className="space-y-2" aria-label="Upload progress" aria-live="polite">
          {queue.map((q) => (
            <li key={q.key} className="flex items-start gap-2.5 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-sm">
              <span className="mt-0.5 shrink-0" aria-hidden="true">
                {q.state === "done" && <Check className="h-4 w-4 text-[#0a6a32]" />}
                {q.state === "error" && <TriangleAlert className="h-4 w-4 text-red-700" />}
                {q.state === "working" && <Loader2 className="h-4 w-4 animate-spin text-[#0a7d3b] motion-reduce:animate-none" />}
                {q.state === "waiting" && <span className="block h-4 w-4 rounded-full border-2 border-stone-300" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-stone-900">{q.name}</span>
                <span className={q.state === "error" ? "block text-red-700" : "block text-stone-600"} role={q.state === "error" ? "alert" : undefined}>
                  {q.state === "waiting" && "Waiting"}
                  {q.state === "working" && "Uploading..."}
                  {q.state === "done" && "Added"}
                  {q.state === "error" && q.message}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <EditPhoto
          key={editing.id}
          image={images.find((i) => i.id === editing.id) ?? editing}
          name={name}
          call={call}
          onProfile={onProfile}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
