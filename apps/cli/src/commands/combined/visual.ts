import { CombinedVisualChanges, CombinedVisualKinds } from "types/combined";
import { z } from "zod/v4";
import { changeSchema, markLine } from "./marks";
import { displayText } from "./utils";

const entries = z.array(
  z
    .object({ text: displayText, change: changeSchema })
    .transform(({ text, change }) => markLine(change, text)),
);
const rows = z.array(
  z
    .object({ label: displayText, result: displayText })
    .transform(({ label, result }) => `${label} → ${result}`),
);
const cases = z.array(
  z
    .object({ label: displayText, before: displayText, after: displayText })
    .transform(({ label, before, after }) =>
      before === after
        ? markLine(undefined, `${label} · ${after}`)
        : markLine(
            CombinedVisualChanges.CHANGED,
            `${label} · ${before} → ${after}`,
          ),
    ),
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
    z.object({
      kind: z.literal(CombinedVisualKinds.CASES),
      caption,
      rows: cases,
    }),
    z.object({
      kind: z.literal(CombinedVisualKinds.PICTURES),
      caption,
      before: displayText.optional(),
      after: displayText,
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
    case CombinedVisualKinds.PICTURES: {
      const before = visual.before ? [`Before · ${visual.before}`] : [];
      return [...before, `After · ${visual.after}`];
    }
    case CombinedVisualKinds.CASES:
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
