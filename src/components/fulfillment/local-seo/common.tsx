import { useId, type ReactNode } from "react";
import { AlertTriangle, Info, Loader2 } from "lucide-react";
import type { Control, FieldPath, FieldValues } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { PageRef } from "@/hooks/useLocalSeo";
import { NO_CHOICE } from "@/lib/fulfillment/localAdsForms";
import { fulfillmentErrorMessage } from "@/lib/fulfillment/work";
import { cn } from "@/lib/utils";
import { ExternalAddress } from "../shared/DetailPanel";
import { InlineError } from "../work/badges";

/** Pieces shared by the Local SEO and Google Ads screens. */

/** The one line that says what these screens do not do. */
export function RecordsOnlyNotice({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** A failed load, with the reason the server gave (for example that the module is not active). */
export function LoadErrorCard({
  title,
  error,
  onRetry,
  retrying,
}: {
  title: string;
  error: unknown;
  onRetry: () => void;
  retrying?: boolean;
}) {
  return (
    <Card>
      <CardContent className="space-y-3 pt-6 text-sm" role="alert">
        <p className="flex items-center gap-2 font-medium">
          <AlertTriangle className="h-4 w-4 text-destructive" aria-hidden="true" />
          {title}
        </p>
        <p className="break-words text-muted-foreground">{fulfillmentErrorMessage(error)}</p>
        <Button variant="outline" size="sm" onClick={onRetry} disabled={retrying}>
          Try again
        </Button>
      </CardContent>
    </Card>
  );
}

export function FormCard({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function FormGrid({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
}

interface FieldProps<T extends FieldValues> {
  control: Control<T>;
  name: FieldPath<T>;
  label: string;
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
}

export function TextField<T extends FieldValues>({
  control,
  name,
  label,
  description,
  disabled,
  className,
  type = "text",
  maxLength,
  placeholder,
  readOnly,
}: FieldProps<T> & { type?: string; maxLength?: number; placeholder?: string; readOnly?: boolean }) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input
              {...field}
              type={type}
              maxLength={maxLength}
              placeholder={placeholder}
              disabled={disabled}
              readOnly={readOnly}
              autoComplete="off"
            />
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

export function TextAreaField<T extends FieldValues>({
  control,
  name,
  label,
  description,
  disabled,
  className,
  rows = 4,
  maxLength,
  placeholder,
}: FieldProps<T> & { rows?: number; maxLength?: number; placeholder?: string }) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Textarea {...field} rows={rows} maxLength={maxLength} placeholder={placeholder} disabled={disabled} />
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

export const selectClass =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

/** A plain select: works with the keyboard and a screen reader without extra wiring. */
export function SelectField<T extends FieldValues>({
  control,
  name,
  label,
  description,
  disabled,
  className,
  options,
  emptyLabel,
}: FieldProps<T> & { options: { value: string; label: string }[]; emptyLabel?: string }) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <select {...field} disabled={disabled} className={selectClass}>
              {emptyLabel !== undefined && <option value={NO_CHOICE}>{emptyLabel}</option>}
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/** A group of checkboxes for choosing several linked records. */
export function CheckListField<T extends FieldValues>({
  control,
  name,
  label,
  description,
  disabled,
  className,
  options,
  emptyText,
}: FieldProps<T> & { options: { value: string; label: string }[]; emptyText: string }) {
  const groupId = useId();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => {
        const chosen: string[] = Array.isArray(field.value) ? field.value : [];
        const toggle = (value: string, checked: boolean) =>
          field.onChange(checked ? [...chosen, value] : chosen.filter((v) => v !== value));
        return (
          <FormItem className={className}>
            <fieldset disabled={disabled} className="min-w-0 space-y-2">
              <legend className="text-sm font-medium leading-none">{label}</legend>
              {options.length === 0 ? (
                <p className="text-sm text-muted-foreground">{emptyText}</p>
              ) : (
                <div className="max-h-44 space-y-1 overflow-y-auto rounded-md border p-2">
                  {options.map((o) => {
                    const id = `${groupId}-${o.value}`;
                    return (
                      <div key={o.value} className="flex items-start gap-2">
                        <input
                          id={id}
                          type="checkbox"
                          className="mt-1 h-4 w-4 shrink-0 accent-primary"
                          checked={chosen.includes(o.value)}
                          onChange={(e) => toggle(o.value, e.target.checked)}
                          onBlur={field.onBlur}
                        />
                        <label htmlFor={id} className="min-w-0 break-words text-sm">
                          {o.label}
                        </label>
                      </div>
                    );
                  })}
                </div>
              )}
            </fieldset>
            {description && <FormDescription>{description}</FormDescription>}
            <FormMessage />
          </FormItem>
        );
      }}
    />
  );
}

/** Save and Cancel, with the server's own refusal message above them. */
export function FormActions({
  saveLabel,
  pending,
  error,
  onCancel,
  note,
}: {
  saveLabel: string;
  pending: boolean;
  error: unknown;
  onCancel: () => void;
  note?: ReactNode;
}) {
  return (
    <div className="space-y-3">
      {!!error && <InlineError message={fulfillmentErrorMessage(error)} />}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
          {saveLabel}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
      </div>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

export const pageLabel = (page: PageRef) => page.page_title?.trim() || page.page_path || page.url || "Untitled page";

export const pageOptions = (pages: PageRef[]) =>
  pages.map((p) => ({ value: p.id, label: p.page_title?.trim() ? `${p.page_title.trim()} (${p.page_path})` : p.page_path }));

/**
 * Linked pages by name. When the page list could not be read, or a page is
 * not in it, the count is still shown so a link is never silently dropped.
 */
export function PageLinks({ ids, pages, className }: { ids: string[]; pages: PageRef[] | undefined; className?: string }) {
  if (ids.length === 0) return <span className="text-muted-foreground">None linked</span>;
  const byId = new Map((pages ?? []).map((p) => [p.id, p]));
  const known = ids.map((id) => byId.get(id)).filter((p): p is PageRef => !!p);
  const unknown = ids.length - known.length;
  return (
    <ul className={cn("space-y-0.5", className)}>
      {known.map((p) => (
        <li key={p.id} className="min-w-0 break-words">
          {p.url ? <ExternalAddress url={p.url} label={pageLabel(p)} /> : pageLabel(p)}
        </li>
      ))}
      {unknown > 0 && (
        <li className="text-muted-foreground">
          {unknown} {unknown === 1 ? "page" : "pages"} linked (name not available)
        </li>
      )}
    </ul>
  );
}

export const linkButton =
  "rounded-sm text-left text-sm font-medium text-primary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
