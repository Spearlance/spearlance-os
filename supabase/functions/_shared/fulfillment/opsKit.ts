// Contract for operation modules added after Phase 4.
//
// A module file exports one factory. core.ts calls it with the helpers below
// and merges its schemas, handlers and tools into the one operation table, so
// every module obeys the same caller, access and error rules. A module file
// must not import values from core.ts (types only), and must not create its
// own database client: it uses caller.db, which carries the caller's token.

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.75.0";
import type { z } from "https://esm.sh/zod@3.23.8";

export interface OpsCaller {
  userId: string;
  role: "admin" | "fmm" | "agent";
  db: SupabaseClient;
}

export type OpsErrorCode =
  | "FORBIDDEN"
  | "MODULE_DISABLED"
  | "INVALID_INPUT"
  | "MAPPING_MISSING"
  | "CONFLICT"
  | "APPROVAL_REQUIRED"
  | "UPSTREAM_UNAVAILABLE";

export interface OpsHelpers {
  /** Calls a typed database function as the caller. 'FF|CODE|message' refusals become structured errors; anything else is logged and hidden. */
  call(caller: OpsCaller, fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** Throws FORBIDDEN unless the caller holds the client, then MODULE_DISABLED unless the module is active for it. */
  requireModule(caller: OpsCaller, clientId: string, moduleKey: string): Promise<void>;
  /** Throws FORBIDDEN unless the caller holds the client. */
  assertClientAccess(caller: OpsCaller, clientId: string): Promise<void>;
  /** Throws a structured error. */
  fail(code: OpsErrorCode, message: string, details?: unknown): never;
  /** Logs a database error and returns the fixed UPSTREAM_UNAVAILABLE error to throw. */
  upstream(where: string, error: unknown): Error;
}

export interface OpsTool {
  name: string;
  description: string;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
  inputSchema: Record<string, unknown>;
}

export const READ_TOOL = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
export const WRITE_TOOL = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export interface OpsModule {
  /** One strict zod object per operation. Unknown fields must be refused (.strict()). */
  schemas: Record<string, z.ZodTypeAny>;
  /** Same keys as schemas. Input is already parsed. */
  // deno-lint-ignore no-explicit-any
  handlers: Record<string, (caller: OpsCaller, input: any) => Promise<unknown>>;
  /** MCP tool definitions; every name must be a key of schemas. inputSchema must set additionalProperties: false. */
  tools: OpsTool[];
}

export type OpsFactory = (h: OpsHelpers) => OpsModule;
