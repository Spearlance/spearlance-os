import { timingSafeEqual } from "node:crypto";
import { extractBearerToken } from "eve/channels/auth";
import { readTask } from "./tasks.ts";

export function mode(env: NodeJS.ProcessEnv) {
  if (env.VERCEL_ENV === "production" || env.VERCEL_TARGET_ENV === "production") return;
  if (env.SALES_EVE_MOCK === "true") return "mock";
  if (env.SALES_EVE_MOCK === "false" && env.SALES_EVE_MODEL?.trim() && env.ANTHROPIC_API_KEY?.trim()) return "model";
}

// Only a new single-decision session or its event stream is needed. Deny history,
// tool stubs, additional turns and approval events even from a signed-in worker.
export async function permits(request: Request, env: NodeJS.ProcessEnv) {
  const secret = env.SALES_EVE_BEARER;
  const token = extractBearerToken(request.headers.get("authorization"));
  if (!mode(env) || !secret || !/^\S{32,256}$/.test(secret) || !token) return false;
  const a = Buffer.from(secret), b = Buffer.from(token);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;

  const { pathname } = new URL(request.url);
  if (request.method === "GET") return /^\/eve\/v1\/session\/[\w-]+\/stream$/.test(pathname);
  if (request.method !== "POST" || pathname !== "/eve/v1/session") return false;
  if (request.headers.get("x-sales-eve-mode") !== mode(env)) return false;
  const max = 16_384;
  if (Number(request.headers.get("content-length")) > max) return false;
  try {
    const bytes = await request.clone().arrayBuffer();
    if (bytes.byteLength > max) return false;
    const envelope = JSON.parse(new TextDecoder().decode(bytes));
    return typeof envelope?.message === "string" && Object.keys(envelope).length === 1 && !!readTask(envelope.message);
  } catch {
    return false;
  }
}
