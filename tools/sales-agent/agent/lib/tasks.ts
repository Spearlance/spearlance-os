import { z } from "zod";

const common = {
  company: z.string().min(1).max(300),
  market: z.string().min(1).max(300),
};
const id = z.string().min(1).max(64);
const sentence = z.string().min(1).max(1000);
const task = z.discriminatedUnion("task", [
  z.strictObject({
    ...common, task: z.literal("research"), reason: z.string().max(500),
    paths: z.array(z.string().min(1).max(400)).max(24), canFindEmail: z.boolean(),
  }),
  z.strictObject({
    ...common, task: z.literal("write"),
    angles: z.array(z.strictObject({ id, finding: sentence })).min(1).max(12),
    actions: z.array(z.strictObject({ id, recommendation: sentence })).min(1).max(12),
    openings: z.array(z.string().max(500)).min(1).max(12),
  }),
]);

export function readTask(message: string) {
  try {
    return task.safeParse(JSON.parse(message)).data;
  } catch {
    return undefined;
  }
}

// Exercises the real Eve transport and the worker's evidence gates without a paid call.
export function scriptedReply(message: string): string {
  const input = readTask(message);
  if (input?.task === "write") {
    const angle = input.angles[0].id;
    const action = input.actions.find(a => a.id === angle) ?? input.actions[0];
    return JSON.stringify({ angle, action: action.id, opening: input.openings[0] });
  }
  if (input?.paths.length)
    return JSON.stringify({ action: "inspect", indices: input.paths.slice(0, 3).map((_, i) => i) });
  return JSON.stringify({ action: input?.canFindEmail ? "find" : "hold", indices: [] });
}
