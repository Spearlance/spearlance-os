import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/hooks/useBuyerQuestionMap";
import { fitValues, type CustomerFitScenario, type FitDraft } from "@/lib/fulfillment/customerFitMap";

type FitUpdate = ReturnType<typeof fitValues>;
type FitDatabase = {
  public: {
    Tables: {
      customer_fit_scenarios: {
        Row: CustomerFitScenario;
        Insert: FitUpdate & { client_id: string };
        Update: FitUpdate;
        Relationships: [];
      };
    };
    Views: { customer_fit_status: { Row: CustomerFitScenario; Relationships: [] } };
    Functions: Record<never, never>;
  };
};

// Use the same signed-in client. The new table has column-level write grants,
// tenant and staff policies, and the Fulfillment audit trigger.
const db = supabase as unknown as SupabaseClient<FitDatabase>;
const fitTable = () => db.from("customer_fit_scenarios");
const fitKey = (id: string | undefined) => ["fulfillment", id, "customer-fit"] as const;

export function useCustomerFitMap(clientId: string | undefined) {
  return useQuery({
    queryKey: fitKey(clientId),
    queryFn: () => fetchAllRows<CustomerFitScenario>((from, to) =>
      db.from("customer_fit_status").select("*").eq("client_id", clientId!).order("service").order("id").range(from, to),
    ),
    enabled: !!clientId,
    staleTime: 60_000,
  });
}

export type FitEdit = { row?: CustomerFitScenario; draft: FitDraft; confirm: boolean };

export async function saveFitScenario(clientId: string, { row, draft, confirm }: FitEdit) {
  if (!clientId || (row && row.client_id !== clientId)) throw new Error("Client changed. Reopen the fit map.");
  const values = fitValues(draft, confirm);
  const write = row
    ? fitTable().update(values).eq("client_id", clientId).eq("id", row.id).eq("updated_at", row.updated_at)
    : fitTable().insert({ ...values, client_id: clientId });
  const { data, error } = await write.select("id").maybeSingle();
  if (error?.code === "23505") throw new Error("A situation already uses this prompt. Use a different public question.");
  if (error?.code === "42501" && values.track_prompt) throw new Error("Check staff access and active AEO and AI visibility services, or save with tracking off.");
  if (error) throw new Error("Could not save. Check your access and the linked question, then retry.");
  if (!data) throw new Error("The record changed or is unavailable. Refresh the map before editing it again.");
  return data;
}

export function useSaveFitScenario(clientId: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (edit: FitEdit) => saveFitScenario(clientId, edit),
    retry: false,
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: fitKey(clientId) }),
        cache.invalidateQueries({ queryKey: ["fulfillment", clientId, "ai-visibility"] }),
        cache.invalidateQueries({ queryKey: ["pulse-customer-fit", clientId] }),
      ]);
    },
  });
}
