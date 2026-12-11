import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { fetchAllRows } from "@/hooks/useBuyerQuestionMap";
import { callFulfillmentApi } from "@/hooks/useTaskLifecycle";
import { parseHistory, type HistoryType } from "@/lib/fulfillment/edits";

/** Every per-client Fulfillment query sits under this key, so one invalidation refreshes every screen. */
export const fulfillmentClientQueryKey = (clientId: string | undefined) => ["fulfillment", clientId] as const;

/**
 * Runs one write operation of the Fulfillment API for the given client and
 * then reloads that client's Fulfillment data. The same operations, checks
 * and audit trail apply to a person here as to an agent.
 */
export function useFulfillmentMutation<TData = unknown>(clientId: string | undefined, operation: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Record<string, unknown>) =>
      callFulfillmentApi<TData>(operation, { client_id: clientId as string, ...input }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: fulfillmentClientQueryKey(clientId) }),
  });
}

export const recordHistoryQueryKey = (clientId: string | undefined, recordType: string, recordId: string) =>
  [...fulfillmentClientQueryKey(clientId), "record-history", recordType, recordId] as const;

/** Who changed one record and when, newest first. Not retried: a refusal is an answer, not a fault. */
export function useRecordHistory(clientId: string | undefined, recordType: HistoryType, recordId: string, enabled = true) {
  return useQuery({
    queryKey: recordHistoryQueryKey(clientId, recordType, recordId),
    queryFn: async () =>
      parseHistory(
        await callFulfillmentApi<unknown>("get_record_history", {
          client_id: clientId as string,
          record_type: recordType,
          record_id: recordId,
          limit: 50,
        }),
      ),
    enabled: enabled && !!clientId && !!recordId,
    staleTime: 30 * 1000,
    retry: false,
  });
}

export interface LinkOptions {
  services: { id: string; name: string }[];
  serviceAreas: { id: string; name: string }[];
  pages: { id: string; page_title: string | null; url: string | null; page_path: string }[];
}

export const linkOptionsQueryKey = (clientId: string | undefined) =>
  [...fulfillmentClientQueryKey(clientId), "link-options"] as const;

/**
 * Everything a form can link a record to: all of the client's services,
 * service areas and pages (the screens themselves load only the ones already
 * linked). Read-only; RLS decides what comes back.
 */
export function useLinkOptions(clientId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: linkOptionsQueryKey(clientId),
    queryFn: async (): Promise<LinkOptions> => {
      const id = clientId as string;
      const [services, serviceAreas, pages] = await Promise.all([
        fetchAllRows<LinkOptions["services"][number]>((from, to) =>
          supabase.from("services").select("id, name").eq("client_id", id).order("name").order("id").range(from, to),
        ),
        fetchAllRows<LinkOptions["serviceAreas"][number]>((from, to) =>
          supabase.from("service_areas").select("id, name").eq("client_id", id).order("name").order("id").range(from, to),
        ),
        fetchAllRows<LinkOptions["pages"][number]>((from, to) =>
          supabase
            .from("website_pages")
            .select("id, page_title, url, page_path")
            .eq("client_id", id)
            .order("page_path")
            .order("id")
            .range(from, to),
        ),
      ]);
      return { services, serviceAreas, pages };
    },
    enabled: enabled && !!clientId,
    staleTime: 60 * 1000,
  });
}

export type BusinessClientRow = Pick<
  Tables<"clients">,
  "id" | "name" | "brand_name" | "legal_name" | "industry" | "hq_city" | "timezone" | "updated_at"
>;
export type BusinessLocationRow = Pick<
  Tables<"client_locations">,
  | "id"
  | "label"
  | "is_primary"
  | "business_name"
  | "phone"
  | "email"
  | "address_line1"
  | "address_line2"
  | "city"
  | "state"
  | "postal_code"
  | "country"
  | "hours_note"
  | "updated_at"
>;
export interface BusinessInfo {
  client: BusinessClientRow | null;
  locations: BusinessLocationRow[];
}

export const businessInfoQueryKey = (clientId: string | undefined) =>
  [...fulfillmentClientQueryKey(clientId), "business-info"] as const;

/** The client's name, industry and locations: only the columns the business information form can change. */
export function useBusinessInfo(clientId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: businessInfoQueryKey(clientId),
    queryFn: async (): Promise<BusinessInfo> => {
      const id = clientId as string;
      const [client, locations] = await Promise.all([
        supabase
          .from("clients")
          .select("id, name, brand_name, legal_name, industry, hq_city, timezone, updated_at")
          .eq("id", id)
          .maybeSingle(),
        supabase
          .from("client_locations")
          .select(
            "id, label, is_primary, business_name, phone, email, address_line1, address_line2, city, state, postal_code, country, hours_note, updated_at",
          )
          .eq("client_id", id)
          .order("is_primary", { ascending: false })
          .order("label"),
      ]);
      if (client.error) throw client.error;
      if (locations.error) throw locations.error;
      return { client: client.data, locations: locations.data ?? [] };
    },
    enabled: enabled && !!clientId,
    staleTime: 60 * 1000,
  });
}
