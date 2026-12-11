import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/** Shared pieces for the Local SEO and Google Ads screen tests. Not a test file itself. */

export type Row = Record<string, unknown>;
export type Reply = { data: unknown; error: unknown };
export type Handler = (input: Row) => Reply;

export interface ApiState {
  tables: Record<string, Row[]>;
  handlers: Record<string, Handler>;
  calls: { operation: string; input: Row }[];
}

/** The mock of `@/integrations/supabase/client`: table reads for names, and the fulfillment-api function. */
export function supabaseMock(api: ApiState) {
  const builder = (table: string) => {
    const filters: Row = {};
    const chain = {
      select: () => chain,
      order: () => chain,
      range: () => chain,
      eq: (column: string, value: unknown) => {
        filters[column] = value;
        return chain;
      },
      then: (resolve: (result: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve({
          data: (api.tables[table] ?? []).filter((row) => Object.entries(filters).every(([c, v]) => row[c] === v)),
          error: null,
        }).then(resolve, reject),
    };
    return chain;
  };
  const invoke = async (name: string, options: { body: { operation: string; input: Row } }) => {
    if (name !== "fulfillment-api") throw new Error(`unexpected function ${name}`);
    const { operation, input } = options.body;
    api.calls.push({ operation, input });
    const handler = api.handlers[operation];
    if (!handler) throw new Error(`no handler for ${operation}`);
    return handler(input);
  };
  return { supabase: { from: (table: string) => builder(table), functions: { invoke } } };
}

export const ok = (data: unknown): Reply => ({ data: { ok: true, data }, error: null });

/** A refusal as supabase-js reports it: a non-2xx answer whose JSON body sits on the error's response. */
export const refused = (code: string, message: string): Reply => ({
  data: null,
  error: {
    name: "FunctionsHttpError",
    message: "Edge Function returned a non-2xx status code",
    context: { json: async () => ({ ok: false, error: { code, message } }) },
  },
});

export function renderWithQuery(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

export const CLIENT = "c1";

export const PAGES: Row[] = [
  { id: "pg1", client_id: CLIENT, page_title: "Home", url: "https://demo-construction.invalid/", page_path: "/" },
  {
    id: "pg2",
    client_id: CLIENT,
    page_title: "Kitchen Remodeling",
    url: "https://demo-construction.invalid/kitchen-remodeling",
    page_path: "/kitchen-remodeling",
  },
];

export const AREAS: Row[] = [
  { id: "ar1", client_id: CLIENT, name: "Concord", region: "NH" },
  { id: "ar2", client_id: CLIENT, name: "Manchester", region: "NH" },
];
