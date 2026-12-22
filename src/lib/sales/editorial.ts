import { z } from "zod";
import { buildOptions, saveSelection } from "./editorialContent";
import { rankedSites } from "./locations";
import { firstTouch, type FirstTouch } from "./prospect";
import type { Prospect } from "./types";

const choiceSchema = z.object({
  angle: z.string(), action: z.string(), opening: z.string(),
}).strict();

// The model sees a menu of measured findings, never the mailbox, source pages,
// private evidence or case study. The caller must first check eligibility.
export function editorialOptions(p: Prospect): ReturnType<typeof buildOptions> {
  const { organic, mentions, prompts } = p;
  const points = rankedSites(p.map_coordinates, p.maps);
  if (p.stage !== "research" || !p.proof.trim() || !points || firstTouch(p).blockers.length ||
      organic === null || mentions === null || prompts === null) return { angles: [], actions: [], openings: [] };
  return buildOptions(p, points, organic, mentions, prompts);
}

// Rebuild the menu from this record at the point of use. No model-supplied
// text becomes a finding, proof, recommendation, subject or call to action.
export function applyEditorial(p: Prospect, choice: unknown): { prospect: Prospect; draft: FirstTouch } | null {
  const parsed = choiceSchema.safeParse(choice);
  if (!parsed.success) return null;
  const { angle, action, opening } = parsed.data;
  const options = editorialOptions(p);
  const selected = options.angles.find(item => item.id === angle);
  const next = options.actions.find(item => item.id === action);
  if (!selected || !next || angle !== action || !options.openings.includes(opening)) return null;

  const prospect = { ...p, opportunity: selected.finding, recommendation: next.recommendation,
    evidence: saveSelection(p.evidence, angle, action, options.openings.indexOf(opening)) };
  const draft = firstTouch(prospect);
  return draft.blockers.length ? null : { prospect, draft };
}
