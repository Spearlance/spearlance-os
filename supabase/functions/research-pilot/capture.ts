// Preserve the original three-round text-only metric. Capture extra response surfaces
// separately for later rounds. A source title or a search suggestion is not a mention.
type Block = {
  type?: string; markdown?: string; text?: string; title?: string; name?: string;
  domain?: string; url?: string; items?: Block[]; headers?: unknown; rows?: unknown;
  table?: unknown; rank_absolute?: number;
};
const content = (block: Block) => block.markdown || block.text || "";
const collectCells = (v: unknown): string => {
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.map(collectCells).filter(Boolean).join(" | ");
  if (!v || typeof v !== "object") return "";
  const c = v as Block;
  return content(c) || c.title || c.name || Object.values(v).map(collectCells).filter(Boolean).join(" | ");
};
export function capture(result: Block & {answer?: string}) {
  const items = result.items ?? [];
  const prose = items.filter(b => b.type?.endsWith("_text") || b.type === "text")
    .map(content).filter(Boolean).join("\n") || result.markdown || result.answer || "";
  const additional = items.flatMap((b, index) => {
    if (!/(?:^|_)(?:table|local_businesses|local_pack|places|local_results)$/.test(b.type ?? "")) return [];
    const table = b.type === "table" || b.type?.endsWith("_table");
    const cards = table ? [] : (b.items ?? []).map(c => ({
      title: c.title || c.name || content(c), domain: c.domain, url: c.url,
    }));
    const text = table
      ? content(b) || collectCells(b.table ?? b.rows ?? b.items)
      : [content(b), ...cards.map(c => c.title).filter(t => t && !content(b).includes(t))].filter(Boolean).join("\n");
    return [{kind: b.type, ordinal: b.rank_absolute ?? index + 1, text, cards}];
  });
  return {
    text: prose,
    capture_version: 2,
    block_types: items.map(b => b.type ?? "unknown"),
    additional,
    // Keep provider markdown for auditing only. It can include navigation, images and sources.
    response_markdown: result.markdown ?? null,
    // Retain a private copy of answer blocks for manual checks without another paid lookup.
    answer_blocks: items.filter(b => !/(?:_images|_navigation_list|_products|_source|_search_results)$/.test(b.type ?? "")),
  };
}
