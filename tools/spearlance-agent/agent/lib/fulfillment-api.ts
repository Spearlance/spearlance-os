import { fulfillmentTarget } from "./environment";

// Plain HTTP calls to the Fulfillment API with one agent identity's own key.
// The key is read from the environment at call time and never reaches the model
// or the session state. Client isolation is enforced by the API, per key.

export type ApiResult = { ok: true; data: Record<string, unknown> } | { ok: false; code: string; message: string };

export async function api(keyEnv: string, operation: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<ApiResult> {
  const token = process.env[keyEnv];
  if (!token) throw new Error(`${keyEnv} is not set.`);
  const res = await fetch(fulfillmentTarget().apiUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ operation, input }),
    signal,
  });
  const json = (await res.json().catch(() => null)) as { ok?: boolean; data?: Record<string, unknown>; error?: { code?: string; message?: string } } | null;
  if (json?.ok && json.data) return { ok: true, data: json.data };
  return { ok: false, code: json?.error?.code ?? `HTTP_${res.status}`, message: json?.error?.message ?? "The Fulfillment API did not answer." };
}
