import { useId, useState, type ReactNode } from "react";
import type { Control, FieldValues, Path } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Option } from "@/lib/fulfillment/edits";
import { cn } from "@/lib/utils";

/** One field of a record form. A form is a list of these plus a schema. */
export type FieldSpec<V extends FieldValues> = {
  name: Path<V>;
  label: string;
  description?: ReactNode;
  /** Takes the full width of the form. Long text and lists always do. */
  wide?: boolean;
} & (
  | { kind: "text" | "url" | "email" | "date"; max?: number; placeholder?: string }
  | { kind: "textarea"; max?: number; rows?: number; checklists?: { label: string; text: string[] }[] }
  /** `emptyLabel` adds a first option that means "no value". */
  | { kind: "select"; options: Option[]; emptyLabel?: string }
  /** A list of tick boxes; the value is the list of ticked values. */
  | { kind: "multi"; options: Option[]; emptyText?: string }
  | { kind: "checkbox" }
);

export const selectClass =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

const INPUT_TYPES = { text: "text", url: "url", email: "email", date: "date" } as const;
const FILTER_FROM = 9;

function MultiSelect({
  label,
  options,
  value,
  onChange,
  disabled,
  emptyText,
  description,
}: {
  label: string;
  options: Option[];
  value: string[];
  onChange: (next: string[]) => void;
  disabled: boolean;
  emptyText?: string;
  description?: ReactNode;
}) {
  const id = useId();
  const [filter, setFilter] = useState("");
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = options.filter((o) => words.every((w) => o.label.toLowerCase().includes(w)));
  const toggle = (optionValue: string, checked: boolean) =>
    onChange(checked ? [...value.filter((v) => v !== optionValue), optionValue] : value.filter((v) => v !== optionValue));

  return (
    <fieldset className="min-w-0 space-y-2" aria-describedby={description ? `${id}-description` : undefined}>
      <legend className="text-sm font-medium leading-none">
        {label} <span className="font-normal text-muted-foreground">({value.length} chosen)</span>
      </legend>
      {options.length === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyText ?? "There is nothing to choose from yet."}</p>
      ) : (
        <>
          {options.length >= FILTER_FROM && (
            <Input
              type="search"
              aria-label={`Filter ${label.toLowerCase()}`}
              placeholder="Filter this list"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="h-8"
            />
          )}
          <ul className="max-h-44 space-y-1.5 overflow-y-auto rounded-md border p-2">
            {shown.length === 0 && <li className="text-sm text-muted-foreground">Nothing matches the filter.</li>}
            {shown.map((option) => {
              const optionId = `${id}-${option.value}`;
              return (
                <li key={option.value} className="flex items-start gap-2">
                  <Checkbox
                    id={optionId}
                    className="mt-0.5"
                    checked={value.includes(option.value)}
                    onCheckedChange={(checked) => toggle(option.value, checked === true)}
                    disabled={disabled}
                  />
                  <label htmlFor={optionId} className="min-w-0 break-words text-sm">
                    {option.label}
                  </label>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {description && (
        <p id={`${id}-description`} className="text-sm text-muted-foreground">
          {description}
        </p>
      )}
    </fieldset>
  );
}

/** Renders the fields of a form, two to a row where they fit. Every control has a visible label. */
export function FormFields<V extends FieldValues>({
  control,
  fields,
  disabled,
}: {
  control: Control<V>;
  fields: FieldSpec<V>[];
  disabled: boolean;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {fields.map((spec) => {
        const wide = spec.wide || spec.kind === "textarea" || spec.kind === "multi" || spec.kind === "checkbox";
        return (
          <FormField
            key={spec.name}
            control={control}
            name={spec.name}
            render={({ field }) => (
              <FormItem className={cn("min-w-0", wide && "sm:col-span-2")}>
                {spec.kind === "multi" ? (
                  <MultiSelect
                    label={spec.label}
                    options={spec.options}
                    value={(field.value as string[] | undefined) ?? []}
                    onChange={field.onChange}
                    disabled={disabled}
                    emptyText={spec.emptyText}
                    description={spec.description}
                  />
                ) : spec.kind === "checkbox" ? (
                  <>
                    <div className="flex items-start gap-2">
                      <FormControl>
                        <Checkbox
                          className="mt-0.5"
                          checked={field.value === true}
                          onCheckedChange={(checked) => field.onChange(checked === true)}
                          disabled={disabled}
                        />
                      </FormControl>
                      <FormLabel className="font-normal leading-snug">{spec.label}</FormLabel>
                    </div>
                    {spec.description && <FormDescription>{spec.description}</FormDescription>}
                  </>
                ) : (
                  <>
                    <FormLabel>{spec.label}</FormLabel>
                    {spec.kind === "textarea" && spec.checklists && (
                      <div role="group" aria-label="Append a checklist" className="flex flex-wrap gap-2">
                        {spec.checklists.map(({ label, text }) => {
                          const current = (field.value as string) || "";
                          const added = current.split("\n").some((line) => line.trim() === label);
                          const next = [current, [label, ...text].join("\n")].filter(Boolean).join("\n\n");
                          const tooLong = spec.max !== undefined && next.length > spec.max;
                          return (
                            <Button
                              key={label}
                              type="button"
                              size="sm"
                              className="h-auto min-h-9 max-w-full whitespace-normal py-1"
                              variant="outline"
                              disabled={disabled || added || tooLong}
                              onClick={() => field.onChange(next)}
                            >
                              {label}{added ? " (added)" : tooLong ? " (no room)" : ""}
                            </Button>
                          );
                        })}
                      </div>
                    )}
                    <FormControl>
                      {spec.kind === "select" ? (
                        <select {...field} value={(field.value as string) ?? ""} disabled={disabled} className={selectClass}>
                          {spec.emptyLabel !== undefined && <option value="">{spec.emptyLabel}</option>}
                          {spec.options.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      ) : spec.kind === "textarea" ? (
                        <Textarea {...field} value={(field.value as string) ?? ""} rows={spec.rows ?? 3} maxLength={spec.max} disabled={disabled} />
                      ) : (
                        <Input
                          {...field}
                          value={(field.value as string) ?? ""}
                          type={INPUT_TYPES[spec.kind]}
                          maxLength={spec.max}
                          placeholder={spec.placeholder}
                          disabled={disabled}
                          autoComplete="off"
                        />
                      )}
                    </FormControl>
                    {spec.description && <FormDescription>{spec.description}</FormDescription>}
                  </>
                )}
                <FormMessage />
              </FormItem>
            )}
          />
        );
      })}
    </div>
  );
}
