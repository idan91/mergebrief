import {
  CombinedVisualChanges,
  CombinedVisualKinds,
  type CombinedVisualChange,
} from "types/combined";
import { z } from "zod/v4";
import { displayText } from "./utils";

const MARKS = {
  [CombinedVisualChanges.ADDED]: "+",
  [CombinedVisualChanges.REMOVED]: "-",
  [CombinedVisualChanges.CHANGED]: "~",
} satisfies Record<CombinedVisualChange, string>;

const entries = z.array(
  z
    .object({
      text: displayText,
      change: z.enum(CombinedVisualChanges).optional().catch(undefined),
    })
    .transform(({ text, change }) => `${change ? MARKS[change] : " "} ${text}`),
);
const rows = z.array(
  z
    .object({ label: displayText, result: displayText })
    .transform(({ label, result }) => `${label} → ${result}`),
);
const caption = displayText;

/** A kind this version does not know reads as no visual. */
export const visualSchema = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal(CombinedVisualKinds.COMPARISON),
      caption,
      before: entries,
      after: entries,
    }),
    z.object({ kind: z.literal(CombinedVisualKinds.RESULTS), caption, rows }),
    z.object({
      kind: z.literal(CombinedVisualKinds.STATES),
      caption,
      states: z.array(
        z.object({ label: displayText, rows, note: displayText.optional() }),
      ),
    }),
    z.object({
      kind: z.literal(CombinedVisualKinds.STEPS),
      caption,
      steps: z.array(
        z.object({ label: displayText, detail: displayText.optional() }),
      ),
    }),
    z.object({
      kind: z.literal(CombinedVisualKinds.TABLE),
      caption,
      columns: z.array(displayText),
      rows: z.array(z.array(displayText)),
    }),
  ])
  .optional()
  .catch(undefined);
type VisualView = NonNullable<z.infer<typeof visualSchema>>;

function listLines(visual: VisualView): readonly string[] {
  switch (visual.kind) {
    case CombinedVisualKinds.COMPARISON:
      return ["Before", ...visual.before, "After", ...visual.after];
    case CombinedVisualKinds.RESULTS:
      return visual.rows;
    case CombinedVisualKinds.STATES:
      return visual.states.flatMap(({ label, rows: results, note }) => [
        `[${label}]`,
        ...results,
        ...(note ? [note] : []),
      ]);
    case CombinedVisualKinds.STEPS:
      return visual.steps.map(({ label, detail }, index) =>
        [`${index + 1}. ${label}`, detail].filter(Boolean).join(" · "),
      );
    case CombinedVisualKinds.TABLE:
      return [visual.columns, ...visual.rows].map((cells) => cells.join(" | "));
  }
}

export function formatVisual(visual: VisualView): string {
  const lines = listLines(visual).map((line) => `  ${line}`);
  return [visual.caption, ...lines].join("\n");
}
