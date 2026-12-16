import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Form } from "@/components/ui/form";
import { useCollectRankRun } from "@/hooks/useLocalSeo";
import {
  RANK_GRID_SIZES,
  RANK_GRID_SPACINGS,
  RANK_REPEATS,
  rankRunCostLabel,
  rankRunFormDefaults,
  rankRunFormSchema,
  rankRunInput,
  type RankRunFormValues,
} from "@/lib/fulfillment/localSeo";
import { FormActions, FormCard, FormGrid, SelectField, TextField } from "./common";

/** Measures one keyword over a grid now. The button states the price, because each run is paid. */
export function RankRunForm({
  clientId,
  targets,
  onClose,
  onMeasured,
}: {
  clientId: string | undefined;
  targets: { value: string; label: string }[];
  onClose: () => void;
  onMeasured: (runId: string) => void;
}) {
  const collect = useCollectRankRun(clientId);
  const form = useForm<RankRunFormValues>({
    resolver: zodResolver(rankRunFormSchema),
    defaultValues: rankRunFormDefaults(targets),
    mode: "onTouched",
  });
  const busy = collect.isPending;
  const cost = rankRunCostLabel(Number(form.watch("grid_size")));

  const submit = (values: RankRunFormValues) => {
    if (!clientId || busy) return;
    collect.mutate(rankRunInput(clientId, values), {
      onSuccess: (result) => {
        const spent = `$${result.cost_usd.toFixed(3)}`;
        if (result.points_not_measured > 0) {
          toast.warning(
            `${result.points_not_measured} points could not be measured. ${result.provider_message ?? ""} The rest are saved. Cost ${spent}.`,
          );
        } else {
          toast.success(`Rank grid measured. Cost ${spent}.`);
        }
        if (result.repeat_failed) toast.warning("The result is saved, but the grid was not set to repeat. Measure it again to set that up.");
        onMeasured(result.run.id);
      },
    });
  };

  return (
    <FormCard
      title="Measure a rank grid"
      note="Searches Google Maps for the keyword from every point of the grid, through DataForSEO, and records where the business appears."
    >
      <Form {...form}>
        <form onSubmit={form.handleSubmit(submit)} aria-label="Measure a rank grid" className="min-w-0 space-y-4" noValidate>
          <FormGrid>
            <TextField
              control={form.control}
              name="keyword"
              label="Keyword"
              placeholder="kitchen remodeling"
              description="What a customer would type into Google Maps."
              maxLength={300}
              disabled={busy}
            />
            <SelectField
              control={form.control}
              name="target"
              label="Business"
              options={[{ value: "", label: "Choose a business" }, ...targets]}
              disabled={busy}
            />
            <SelectField
              control={form.control}
              name="grid_size"
              label="Grid size"
              options={RANK_GRID_SIZES.map((n) => ({ value: String(n), label: `${n} × ${n} (${n * n} points)` }))}
              disabled={busy}
            />
            <SelectField
              control={form.control}
              name="grid_spacing_m"
              label="Distance between points"
              options={RANK_GRID_SPACINGS.map((s) => ({ value: String(s.metres), label: s.label }))}
              disabled={busy}
            />
            <SelectField
              control={form.control}
              name="repeat"
              label="Measure again"
              options={RANK_REPEATS.map((r) => ({ ...r }))}
              disabled={busy}
            />
            <TextField
              control={form.control}
              name="center"
              label="Grid centre (optional)"
              placeholder="43.2081, -71.5376"
              description="Latitude and longitude. Left empty, the last grid's centre is used, or the business's place on Google Maps."
              maxLength={60}
              disabled={busy}
            />
            <TextField
              control={form.control}
              name="area_name"
              label="Location name (optional)"
              placeholder="Jacksonville, FL"
              description="Where the grid is centred. Left empty, the town Google shows there is used."
              maxLength={80}
              disabled={busy}
            />
          </FormGrid>
          <FormActions
            saveLabel={busy ? "Measuring, up to two minutes" : `Measure (${cost})`}
            pending={busy}
            error={collect.error}
            onCancel={onClose}
          />
        </form>
      </Form>
    </FormCard>
  );
}
