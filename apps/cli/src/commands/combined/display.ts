import { formatDisplayPath } from "brief-core/hidden-chars";
import { ProductQueryIds } from "contract";
import { z } from "zod/v4";
import { buildSkewError } from "../../utils";

const text = z.string().transform(formatDisplayPath);

const passage = z
  .object({
    kind: text,
    side: text,
    path: text,
    startLine: z.number(),
    endLine: z.number(),
    lines: z.array(text),
  })
  .transform(({ kind, side, path, startLine, endLine, lines }) => {
    const location = `${kind} · ${side} · ${path}:${startLine}-${endLine}`;
    return [location, ...lines.map((line) => `  ${line}`)].join("\n");
  });

const outcome = z.object({
  title: text,
  explanation: text,
  table: z.array(z.array(text)).optional(),
  gaps: z.array(text).optional(),
});

const answer = z.object({ lead: text, outcomes: z.array(outcome) });
const result = z.object({ id: text, baseSha: text, headSha: text });
const evidenceOutcome = outcome.extend({
  first: passage,
  related: z.array(passage),
});

function formatOutcome(view: z.infer<typeof outcome>): string {
  const lines = [view.title, view.explanation];
  for (const row of view.table ?? []) {
    lines.push(row.join(" | "));
  }
  for (const gap of view.gaps ?? []) {
    lines.push(`Gap · ${gap}`);
  }
  return lines.join("\n");
}

function formatResult(view: z.infer<typeof result>): string {
  return `Result ${view.id} · ${view.baseSha}..${view.headSha}`;
}

const show = z
  .object({
    state: text,
    canRequest: z.boolean(),
    limitation: text.optional(),
    result: result.extend({ answer }).optional(),
  })
  .transform((view) => {
    const availability = view.canRequest
      ? "request available"
      : "request unavailable";
    const lines = [`${view.state} · ${availability}`];
    if (view.limitation) {
      lines.push(view.limitation);
    }
    if (view.result) {
      const { lead, outcomes } = view.result.answer;
      lines.push(
        formatResult(view.result),
        lead,
        ...outcomes.map(formatOutcome),
      );
    }
    return lines.join("\n");
  });

const history = z
  .object({ results: z.array(result) })
  .transform(({ results }) => {
    return results.map(formatResult).join("\n") || "No saved results";
  });

const evidence = z
  .object({
    resultId: text,
    answer: answer.extend({ outcomes: z.array(evidenceOutcome) }),
  })
  .transform((view) => {
    const lines = [`Result ${view.resultId}`, view.answer.lead];
    for (const item of view.answer.outcomes) {
      lines.push(formatOutcome(item), item.first, ...item.related);
    }
    return lines.join("\n");
  });

const displays = {
  [ProductQueryIds.READ_COMBINED]: show,
  [ProductQueryIds.READ_COMBINED_HISTORY]: history,
  [ProductQueryIds.READ_COMBINED_EVIDENCE]: evidence,
};

export type CombinedOperationId = keyof typeof displays;

export function formatCombined(id: CombinedOperationId, body: string): string {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    throw buildSkewError("Combined");
  }
  const view = displays[id].safeParse(value);
  if (!view.success) {
    throw buildSkewError("Combined");
  }
  return view.data + "\n";
}
