import { ProviderConnectionTypes } from "types/connections";
import { formatDisplayPath } from "brief-core/hidden-chars";
import { ProductActionIds, ProductQueryIds } from "contract";
import { Providers } from "types/generator-config";
import { z } from "zod/v4";
import { buildSkewError } from "../../utils";

const text = z.string().transform(formatDisplayPath);

const estimate = z.object({
  available: z.boolean(),
  reason: text.optional(),
  quoteId: text.optional(),
  expiresAt: text.optional(),
  inputTokens: z.number().optional(),
  maxOutputTokens: z.number().optional(),
  reservedMicros: z.number().optional(),
  route: z.object({ provider: text, model: text, effort: text }).optional(),
});

function formatEstimate(view: z.infer<typeof estimate>): string {
  if (!view.available) {
    return ["Estimate unavailable", view.reason].filter(Boolean).join(" · ");
  }

  const details = [
    view.quoteId ? `Quote ${view.quoteId}` : "Estimate available",
  ];
  if (view.expiresAt) {
    details.push(`expires ${view.expiresAt}`);
  }
  const selected = view.route;
  if (selected) {
    details.push(
      [selected.provider, selected.model, selected.effort].join(" / "),
    );
  }
  const provider = z.enum(Providers).safeParse(selected?.provider);
  const local =
    provider.success &&
    !z.enum(ProviderConnectionTypes).safeParse(provider.data).success;
  const limits = [];
  if (view.inputTokens !== undefined) {
    limits.push(`${view.inputTokens} input tokens`);
  }
  if (view.maxOutputTokens !== undefined) {
    limits.push(
      local
        ? `${view.maxOutputTokens} output tokens reserved`
        : `${view.maxOutputTokens} max output tokens`,
    );
  }
  if (view.reservedMicros !== undefined) {
    limits.push(`${view.reservedMicros} micros reserved`);
  }
  const notice = local
    ? "One local CLI launch. Actual token use and internal retries may vary."
    : undefined;
  return [details.join(" · "), limits.join(" · "), notice]
    .filter(Boolean)
    .join("\n");
}

const attempt = z
  .object({
    id: text,
    state: text,
    disposition: text.optional(),
    elapsedMs: z.number().optional(),
    reason: text.optional(),
  })
  .transform(({ id, state, elapsedMs, reason, disposition }) => {
    const elapsed =
      elapsedMs === undefined ? undefined : `${elapsedMs} ms elapsed`;
    return [`Attempt ${id}`, disposition, state, elapsed, reason]
      .filter(Boolean)
      .join(" · ");
  });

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
  [ProductQueryIds.ESTIMATE_COMBINED]: estimate.transform(formatEstimate),
  [ProductQueryIds.READ_COMBINED_REQUEST]: attempt,
  [ProductActionIds.REQUEST_COMBINED]: attempt,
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
