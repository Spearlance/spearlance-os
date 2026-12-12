// Photo handling for the expert approvals page: checks the file in the browser, re-encodes it through a canvas
// (which drops EXIF, so no location data is uploaded) at a sensible size, and uploads it straight to private
// Storage with the one-time signed URL the Edge Function hands out. Nothing here stores anything.

import type { Call, PortalProfile } from "@/lib/expertPortal";

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const IMAGE_ACCEPT = IMAGE_TYPES.join(",");
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const IMAGE_MAX_SIDE = 2400;
export const IMAGE_QUALITY = 0.9;
export const MAX_IMAGES = 20;

export type ImageProblemReason = "type" | "too_large" | "unreadable" | "upload" | "limit";

export class ImageProblem extends Error {
  reason: ImageProblemReason;
  constructor(reason: ImageProblemReason) {
    super(reason);
    this.reason = reason;
  }
}

export function describeImageProblem(reason: ImageProblemReason): string {
  switch (reason) {
    case "type": return "Please choose a JPG, PNG or WebP photo.";
    case "too_large": return "That photo is larger than 10 MB. Please choose a smaller one.";
    case "unreadable": return "We couldn't read that photo. Please try a different one, or take a new photo.";
    case "limit": return `You can have up to ${MAX_IMAGES} photos. Remove one to add another.`;
    default: return "The photo didn't upload. Please check your connection and try again.";
  }
}

export interface PreparedImage {
  blob: Blob;
  mime: (typeof IMAGE_TYPES)[number];
  width: number;
  height: number;
}

type Drawable = { source: CanvasImageSource; width: number; height: number; close: () => void };

async function decode(file: File): Promise<Drawable> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      // fall through to an <img>
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => undefined };
  } catch {
    throw new ImageProblem("unreadable");
  } finally {
    URL.revokeObjectURL(url);
  }
}

const toBlob = (canvas: HTMLCanvasElement, mime: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));

/**
 * Checks type and size, then re-encodes the photo through a canvas: longest side at most 2400 px, JPEG (or WebP for a
 * WebP original) at about 0.9. Re-encoding discards EXIF, including any location. If it cannot be done, the upload is
 * blocked rather than sending the original.
 */
export async function prepareImage(file: File): Promise<PreparedImage> {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) throw new ImageProblem("type");
  if (file.size > IMAGE_MAX_BYTES) throw new ImageProblem("too_large");
  let drawable: Drawable;
  try {
    drawable = await decode(file);
  } catch (e) {
    throw e instanceof ImageProblem ? e : new ImageProblem("unreadable");
  }
  try {
    if (!drawable.width || !drawable.height) throw new ImageProblem("unreadable");
    const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(drawable.width, drawable.height));
    const width = Math.max(1, Math.round(drawable.width * scale));
    const height = Math.max(1, Math.round(drawable.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new ImageProblem("unreadable");
    // A flat white behind it, so a transparent PNG does not turn black as a JPEG.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(drawable.source, 0, 0, width, height);
    let mime: PreparedImage["mime"] = file.type === "image/webp" ? "image/webp" : "image/jpeg";
    let blob = await toBlob(canvas, mime, IMAGE_QUALITY);
    if (blob && blob.type !== mime) {
      mime = "image/jpeg";
      blob = await toBlob(canvas, mime, IMAGE_QUALITY);
    }
    if (!blob || blob.size === 0 || blob.type !== mime) throw new ImageProblem("unreadable");
    if (blob.size > IMAGE_MAX_BYTES) throw new ImageProblem("too_large");
    return { blob, mime, width, height };
  } catch (e) {
    throw e instanceof ImageProblem ? e : new ImageProblem("unreadable");
  } finally {
    drawable.close();
  }
}

/** begin, upload to the signed URL (no Supabase key, no cookies, no referrer), confirm. Returns the fresh profile. */
export async function uploadPrepared(prepared: PreparedImage, kind: "main" | "additional", call: Call): Promise<PortalProfile> {
  const begin = await call<{ image_id: string; upload_url: string }>("begin_image_upload", {
    mime_type: prepared.mime, size_bytes: prepared.blob.size, image_kind: kind,
  });
  let ok = false;
  try {
    const res = await fetch(begin.upload_url, {
      method: "PUT",
      headers: { "Content-Type": prepared.mime },
      body: prepared.blob,
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    ok = res.ok;
  } catch {
    ok = false;
  }
  if (!ok) {
    // Retire the pending upload so it does not count towards the limit.
    try { await call("remove_image", { image_id: begin.image_id }); } catch { /* it expires on its own */ }
    throw new ImageProblem("upload");
  }
  const out = await call<{ profile: PortalProfile }>("confirm_image_upload", {
    image_id: begin.image_id, width: prepared.width, height: prepared.height,
  });
  return out.profile;
}
