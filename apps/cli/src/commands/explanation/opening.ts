import {
  ExplanationChangeTypes,
  type ExplanationChangeType,
} from "types/explanation";
import { z } from "zod/v4";
import { flowSchema, formatFlow } from "./flow";
import { displayText } from "./utils";

const TYPE_LABELS = {
  [ExplanationChangeTypes.BUG_FIX]: "Bug fix",
  [ExplanationChangeTypes.FEATURE]: "New feature",
  [ExplanationChangeTypes.REFACTOR]: "Refactor",
  [ExplanationChangeTypes.DOCUMENTATION]: "Documentation",
  [ExplanationChangeTypes.CHORE]: "Maintenance",
} satisfies Record<ExplanationChangeType, string>;

const term = z.object({ term: displayText, meaning: displayText });

/** What an answer says before its outcomes. A part this version does not know is left out. */
export const openingShape = {
  headline: displayText,
  summary: displayText,
  type: z.enum(ExplanationChangeTypes).optional().catch(undefined),
  area: displayText.optional(),
  why: displayText.optional(),
  check: z.object({ text: displayText }).optional().catch(undefined),
  terms: z.array(term).optional().catch(undefined),
  flow: flowSchema,
};
const opening = z.object(openingShape);

export function listOpening(view: z.infer<typeof opening>): readonly string[] {
  const { headline, summary, type, area, why, check, terms, flow } = view;
  const lines = [headline];
  if (summary) {
    lines.push(summary);
  }
  if (type) {
    lines.push(`Type · ${TYPE_LABELS[type]}`);
  }
  if (area) {
    lines.push(`Area · ${area}`);
  }
  if (why) {
    lines.push(`Why · ${why}`);
  }
  if (check) {
    lines.push(`Check first · ${check.text}`);
  }
  for (const { term: name, meaning } of terms ?? []) {
    lines.push(`Term · ${name}: ${meaning}`);
  }
  if (flow) {
    lines.push(formatFlow(flow));
  }
  return lines;
}
