// The trial covers one short paragraph or heading. Preserve the surrounding
// markup verbatim. Refuse mixed content, attributes in the replacement text,
// invisible directional controls and changes that need a richer preview.
export function reviewableText(before: string, after: string) {
  const simple = /^(<(?<tag>h[1-6]|p|span)(?: [^<>]*)?>)?([^<>]+)(<\/\k<tag>>)?$/i;
  const from = simple.exec(before);
  const to = simple.exec(after);
  if (!from || !to || !from[3].trim() || !to[3].trim()) return false;
  return before !== after && !!from[1] === !!from[4] && from[1] === to[1] && from[4] === to[4] &&
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(before + after);
}

// Matching a label or option number in chat is never permission to write.
export function explicitDecision(session: string, interaction: string, decision: string, marker: unknown) {
  return (decision === "approve" || decision === "deny") &&
    marker === encodeURIComponent(JSON.stringify([session, interaction, decision]));
}
