import { useRef, useState, type DragEvent } from "react";
import { Camera, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Call, PortalImage, PortalProfile } from "@/lib/expertPortal";
import {
  IMAGE_ACCEPT, MAX_IMAGES, ImageProblem, describeImageProblem, prepareImage, uploadPrepared,
} from "@/lib/expertPortalImages";
import { ExpertAvatar, ReviewBadge, describeError, primaryButton, secondaryButton } from "./ui";

export type UploadPhase = "idle" | "preparing" | "uploading";

/** Runs one photo at a time through check, re-encode, upload and confirm. Shared by the main-photo box and the gallery. */
export function usePhotoUpload(call: Call, onProfile: (p: PortalProfile) => void) {
  const [phase, setPhase] = useState<UploadPhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const upload = async (file: File, kind: "main" | "additional"): Promise<boolean> => {
    setError(null);
    setDone(false);
    try {
      setPhase("preparing");
      const prepared = await prepareImage(file);
      setPhase("uploading");
      onProfile(await uploadPrepared(prepared, kind, call));
      setDone(true);
      return true;
    } catch (e) {
      setError(e instanceof ImageProblem ? describeImageProblem(e.reason) : describeError(e));
      return false;
    } finally {
      setPhase("idle");
    }
  };
  return { phase, error, done, upload, clear: () => { setError(null); setDone(false); } };
}

export const PHASE_TEXT: Record<Exclude<UploadPhase, "idle">, string> = {
  preparing: "Getting your photo ready...",
  uploading: "Uploading your photo...",
};

/** The main photo: a large preview, drag and drop or tap to choose, replace, and remove. */
export function MainPhoto({ name, image, imageCount, call, onProfile, compact = false }: {
  name: string; image: PortalImage | null; imageCount: number; call: Call; onProfile: (p: PortalProfile) => void; compact?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const { phase, error, done, upload, clear } = usePhotoUpload(call, onProfile);
  const busy = phase !== "idle";
  const full = !image && imageCount >= MAX_IMAGES;

  const take = (file: File | undefined) => {
    if (!file || busy) return;
    setConfirmRemove(false);
    void upload(file, "main");
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    take(e.dataTransfer.files?.[0]);
  };
  const remove = async () => {
    if (!image) return;
    setRemoving(true);
    setRemoveError(null);
    try {
      const out = await call<{ profile: PortalProfile }>("remove_image", { image_id: image.id });
      onProfile(out.profile);
      setConfirmRemove(false);
      clear();
    } catch (e) {
      setRemoveError(describeError(e));
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); if (!busy) setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={cn(
        "flex flex-col gap-5 rounded-2xl border-2 border-dashed p-4 motion-safe:transition-colors sm:flex-row sm:items-center sm:p-5",
        over ? "border-[#0a7d3b] bg-emerald-50" : "border-stone-300 bg-stone-50/70",
      )}
    >
      <div className={cn("relative mx-auto shrink-0 overflow-hidden rounded-2xl bg-white ring-1 ring-stone-200", compact ? "h-32 w-32" : "h-40 w-40 sm:h-44 sm:w-44")}>
        <ExpertAvatar name={name} url={image?.url} alt={image?.alt_text} className="h-full w-full text-4xl" />
        {busy && (
          <div className="absolute inset-0 flex items-center justify-center bg-white/80" aria-hidden="true">
            <Loader2 className="h-8 w-8 animate-spin text-[#0a7d3b] motion-reduce:animate-none" />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-3 text-center sm:text-left">
        <div className="space-y-1">
          <p className="text-base font-medium text-stone-900">{image ? "Your main photo" : "Add your main photo"}</p>
          <p className="text-[0.95rem] leading-relaxed text-stone-600">
            {image
              ? "This is the photo we use to introduce you. Choose another to replace it."
              : "A clear, friendly photo of your face works best. Drag one here, or choose one from your phone or computer."}
          </p>
          {image && <div className="flex justify-center sm:justify-start"><ReviewBadge review={image.review} /></div>}
        </div>
        <input
          ref={input}
          type="file"
          accept={IMAGE_ACCEPT}
          aria-label="Photo file"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }}
        />
        <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
          <Button type="button" className={primaryButton} onClick={() => input.current?.click()} disabled={busy || full}>
            {image ? <Camera className="mr-2 h-4 w-4" aria-hidden="true" /> : <ImagePlus className="mr-2 h-4 w-4" aria-hidden="true" />}
            {image ? "Replace photo" : "Choose a photo"}
          </Button>
          {image && !confirmRemove && (
            <Button type="button" variant="outline" className={secondaryButton} onClick={() => setConfirmRemove(true)} disabled={busy}>
              <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
              Remove
            </Button>
          )}
        </div>
        {confirmRemove && (
          <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white p-3 sm:justify-start">
            <span className="text-sm text-stone-800">Remove your main photo?</span>
            <Button type="button" size="sm" className="h-9 bg-red-700 text-white hover:bg-red-800" onClick={remove} disabled={removing}>
              {removing ? "Removing..." : "Yes, remove it"}
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-9" onClick={() => setConfirmRemove(false)}>Keep it</Button>
          </div>
        )}
        <div aria-live="polite" className="min-h-5 text-sm">
          {busy && <p role="status" className="text-stone-700">{PHASE_TEXT[phase as Exclude<UploadPhase, "idle">]}</p>}
          {!busy && error && <p role="alert" className="font-medium text-red-700">{error}</p>}
          {!busy && removeError && <p role="alert" className="font-medium text-red-700">{removeError}</p>}
          {!busy && !error && done && <p role="status" className="font-medium text-[#0a6a32]">Photo saved. Your Spearlance team will review it.</p>}
          {full && <p className="text-stone-700">You have reached the limit of {MAX_IMAGES} photos. Remove one first.</p>}
        </div>
        <p className="text-xs text-stone-600">JPG, PNG or WebP, up to 10 MB. Location details are removed from the photo before it is uploaded.</p>
      </div>
    </div>
  );
}
