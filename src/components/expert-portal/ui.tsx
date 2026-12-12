import { useState, type ComponentProps, type ReactNode } from "react";
import { CheckCircle2, Clock, Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { PortalError, REVIEW_LABEL } from "@/lib/expertPortal";

/**
 * Shared look of the expert approvals page. Colours are chosen for this page and checked for AA contrast:
 * a deep forest ink for the header, a quiet stone paper behind white panels, and a deeper brand green for
 * anything that carries text (the bright Spearlance green is for the dark header only).
 */
export const INK = "bg-[#0d1f16]";
export const PAPER = "bg-[#f3f5f1]";
export const primaryButton = "h-11 bg-[#0a7d3b] px-5 text-white hover:bg-[#086a32] focus-visible:ring-[#0a7d3b]";
export const secondaryButton = "h-11 border-stone-300 bg-white px-5 text-stone-800 hover:bg-stone-50";
export const selectClass =
  "flex h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0a7d3b] focus-visible:ring-offset-2 md:text-sm";
export const fieldClass = "h-11 focus-visible:ring-[#0a7d3b]";
export const textareaClass = "text-base focus-visible:ring-[#0a7d3b] md:text-sm";
/** A dark forest band with a soft green glow, used behind the header and the sign-in card. */
export const BAND = "bg-[#0d1f16] bg-[image:radial-gradient(620px_240px_at_14%_0%,rgba(25,224,110,0.17),transparent_70%)]";

export const FIELD_NAMES: Record<string, string> = {
  role_title: "role", short_bio: "short bio", long_bio: "longer bio", headshot_url: "photo link", preferred_topics: "topics",
  availability_notes: "availability", credential_name: "name", issuer: "issuer", credential_number: "credential number", credential_type: "type",
  credential_status: "status", issued_date: "date issued", expiry_date: "expiry date", evidence_url: "proof link", organization: "organization",
  relationship_type: "relationship", membership_status: "status", platform_name: "name", profile_type: "type", profile_url: "address", password: "password",
  caption: "caption", alt_text: "description", file: "photo", images: "photos",
  typed_name: "your full name", statement: "the wording", reason: "your reason", shown_text: "the wording",
};

export function describeError(e: unknown): string {
  if (!(e instanceof PortalError)) return "Something went wrong. Please try again.";
  switch (e.failure) {
    case "invalid": {
      if (e.fields.includes("images")) return "You can have up to 20 photos. Remove one to add another.";
      if (e.fields.includes("file")) return "That photo could not be used. Please choose a JPG, PNG or WebP photo.";
      const names = e.fields.map((f) => FIELD_NAMES[f] ?? "").filter(Boolean);
      return names.length ? `Please check: ${[...new Set(names)].join(", ")}.` : "Please check what you entered and try again.";
    }
    case "rate_limited": return "You have made a lot of changes in a short time. Please wait a little and try again.";
    case "locked": return "Too many tries. Sign-in is paused for 15 minutes. Please try again later, or contact your Spearlance contact.";
    case "invalid_credentials": return "That did not work. Check the details and try again.";
    default: return "Something went wrong. Please try again.";
  }
}

export function Field({ id, label, hint, children, className }: { id: string; label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="text-[0.95rem] font-medium text-stone-900">{label}</Label>
      {children}
      {hint && <p id={`${id}-hint`} className="text-sm text-stone-600">{hint}</p>}
    </div>
  );
}

/** The confirmation line under a form: a clear error, or "Saved". Announced to screen readers. */
export function Status({ error, saved }: { error: string | null; saved: boolean }) {
  return (
    <div aria-live="polite" className="min-h-6 text-sm">
      {error && <p role="alert" className="font-medium text-red-700">{error}</p>}
      {!error && saved && (
        <p role="status" className="inline-flex items-center gap-1.5 font-medium text-[#0a6a32]">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          Saved
        </p>
      )}
    </div>
  );
}

export function ReviewBadge({ review }: { review: "confirmed" | "awaiting_review" }) {
  const confirmed = review === "confirmed";
  const Icon = confirmed ? CheckCircle2 : Clock;
  return (
    <span className={cn("inline-flex w-fit items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium leading-tight",
      confirmed ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900")}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {REVIEW_LABEL[review]}
    </span>
  );
}

/** A white panel with a title. The one container the page is built from. */
export function Panel({ title, description, action, children, className }: {
  title?: string; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={cn("rounded-2xl border border-stone-200 bg-white p-5 shadow-[0_1px_2px_rgba(13,31,22,0.05)] sm:p-7", className)}>
      {(title || action) && (
        <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            {title && <h2 className="text-xl font-semibold tracking-tight text-stone-900">{title}</h2>}
            {description && <p className="max-w-prose text-[0.95rem] leading-relaxed text-stone-600">{description}</p>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

/** A calm empty state: an icon, one sentence on what goes here, and (optionally) the action. */
export function Empty({ icon: Icon, title, children }: { icon: (p: { className?: string }) => ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-stone-300 bg-stone-50/70 px-6 py-9 text-center">
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#0a7d3b] shadow-sm ring-1 ring-stone-200">
        <Icon className="h-6 w-6" />
      </span>
      <p className="text-base font-medium text-stone-900">{title}</p>
      {children && <div className="mt-1.5 max-w-sm text-[0.95rem] leading-relaxed text-stone-600">{children}</div>}
    </div>
  );
}

/** A password box with a show/hide button. */
export function PasswordInput({ id, ...props }: ComponentProps<typeof Input> & { id: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input id={id} type={shown ? "text" : "password"} className={cn(fieldClass, "pr-12")} {...props} />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md text-stone-600 hover:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0a7d3b]"
      >
        {shown ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
      </button>
    </div>
  );
}

export function initialsOf(name: string): string {
  const words = name.replace(/[^\p{L}\p{N}\s'-]/gu, "").split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words.slice(0, 1);
  return letters.map((w) => w[0]).join("").toUpperCase() || "?";
}

/** The expert's photo, or their initials when there is none. */
export function ExpertAvatar({ name, url, alt, className }: { name: string; url: string | null | undefined; alt?: string | null; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (url && !broken) {
    return <img src={url} alt={alt || `Photo of ${name}`} onError={() => setBroken(true)} referrerPolicy="no-referrer" className={cn("object-cover", className)} />;
  }
  return (
    <span aria-hidden="true" className={cn("flex items-center justify-center bg-[#d9efe1] font-semibold text-[#0a5a2b]", className)}>
      {initialsOf(name)}
    </span>
  );
}
