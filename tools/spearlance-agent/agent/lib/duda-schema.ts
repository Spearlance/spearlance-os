import { defineTool } from "eve/tools";
import { z } from "zod";
import schemas from "./duda-schemas.json" with { type: "json" };

// The props schema of each Duda element type, extracted from Duda's own OpenAPI
// (docs/duda-api/02-widget-schemas.md). No network call: it is bundled at build time.
const data = schemas as { shared: string; bindings: string; examples: string; types: Record<string, string> };

export function dudaSchemaTool() {
  return defineTool({
    description:
      "Exact schema of Duda element types: every data and style property with its allowed values, taken from Duda's API definition. Call it with no types for the list of element types, or with up to 6 types before inserting or restyling them. section 'shared' gives the link object, image sources, the common style keys (spacing, size, background, border, flex, breakpoint overrides) and shared sub-schemas; 'examples' gives minimal valid bodies; 'bindings' gives connected data. Enum values are case-sensitive exactly as shown. An unknown property is rejected by Duda.",
    inputSchema: z.object({
      types: z.array(z.string().regex(/^[A-Z_]{3,40}$/)).max(6).optional(),
      section: z.enum(["shared", "examples", "bindings"]).optional(),
    }),
    async execute({ types, section }) {
      if (section) return { section, text: data[section] };
      if (!types?.length) return { element_types: Object.keys(data.types), note: "Pass types for their schemas, or section 'shared' for the style system and link object." };
      const out: Record<string, string> = {};
      for (const t of types) out[t] = data.types[t] ?? "No such element type.";
      return { schemas: out, note: "Property lists marked (common) are in section 'shared'." };
    },
  });
}
