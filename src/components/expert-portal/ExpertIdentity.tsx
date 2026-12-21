import { Building2 } from "lucide-react";
import { ExpertAvatar } from "./ui";

/** Shared identity header. A reader never needs a portal session or a whole profile. */
export function ExpertIdentity({ name, roleTitle, business, photo, heading: Heading = "h1" }: {
  name: string;
  roleTitle?: string | null;
  business?: string | null;
  photo?: { url: string | null; alt_text: string | null };
  heading?: "h1" | "h2";
}) {
  return (
    <div className="flex items-center gap-4 sm:gap-6">
      <ExpertAvatar key={photo?.url} name={name} url={photo?.url} alt={photo?.alt_text}
        className="h-16 w-16 shrink-0 rounded-full text-xl ring-[3px] ring-[#19e06e]/70 min-[375px]:h-20 min-[375px]:w-20 min-[375px]:text-2xl sm:h-28 sm:w-28 sm:text-4xl sm:ring-4" />
      <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
        <Heading className="text-xl font-semibold leading-tight tracking-tight min-[375px]:text-2xl sm:text-4xl">{name}</Heading>
        {roleTitle && <p className="text-sm text-white/85 min-[375px]:text-base sm:text-lg">{roleTitle}</p>}
        {business && (
          <p className="flex items-center gap-1.5 text-sm text-white/75 sm:text-base">
            <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {business}
          </p>
        )}
      </div>
    </div>
  );
}
