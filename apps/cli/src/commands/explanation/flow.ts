import { z } from "zod/v4";
import { changeSchema, markLine } from "./marks";
import { displayText } from "./utils";

const node = z.object({
  label: displayText,
  detail: displayText.optional(),
  change: changeSchema,
});
const branch = z.object({ when: displayText, steps: z.array(node) });
const path = z.object({
  name: displayText.optional(),
  steps: z.array(node.extend({ branch: branch.optional() })),
});

/** A shape this version does not know reads as no flow. */
export const flowSchema = z
  .object({ caption: displayText, paths: z.array(path) })
  .optional()
  .catch(undefined);
type FlowView = NonNullable<z.infer<typeof flowSchema>>;
type PathView = FlowView["paths"][number];

function formatNode(
  { label, detail, change }: z.infer<typeof node>,
  index: number,
): string {
  const text = [label, detail].filter(Boolean).join(" · ");
  return markLine(change, `${index + 1}. ${text}`);
}

function listSteps({ name, steps }: PathView): readonly string[] {
  const lines = steps.flatMap(({ branch: side, ...step }, index) => {
    const own = formatNode(step, index);
    if (!side) {
      return [own];
    }
    const detour = side.steps.map(formatNode).map((line) => `       ${line}`);
    return [own, `     ${side.when}:`, ...detour];
  });
  return name ? [`[${name}]`, ...lines] : lines;
}

export function formatFlow({ caption, paths }: FlowView): string {
  const lines = paths.flatMap(listSteps).map((line) => `  ${line}`);
  return [caption, ...lines].join("\n");
}
