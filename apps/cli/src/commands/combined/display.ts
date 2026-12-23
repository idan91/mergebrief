import { ProviderConnectionTypes } from "types/connections";
import { ProductActionIds, ProductQueryIds } from "contract";
import { CombinedAttemptStates } from "types/combined";
import { Providers } from "types/generator-config";
import { z } from "zod/v4";
import { buildSkewError } from "../../utils";
import { flowSchema, formatFlow } from "./flow";
import { displayText } from "./utils";
import { formatVisual, visualSchema } from "./visual";

const estimate = z.object({
  available: z.boolean(),
  reason: displayText.optional(),
  quoteId: displayText.optional(),
  expiresAt: displayText.optional(),
  inputTokens: z.number().optional(),
  maxOutputTokens: z.number().optional(),
  route: z
    .object({ provider: displayText, model: displayText, effort: displayText })
    .optional(),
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
  const notice = local
    ? "One local CLI launch. Actual token use and internal retries may vary."
    : undefined;
  return [details.join(" · "), limits.join(" · "), notice]
    .filter(Boolean)
    .join("\n");
}

const UNCERTAIN_NOTICE =
  "The provider may have charged this run. Another request starts a new one.";

const attempt = z
  .object({
    id: displayText,
    state: displayText,
    disposition: displayText.optional(),
    elapsedMs: z.number().optional(),
    reason: displayText.optional(),
  })
  .transform(({ id, state, elapsedMs, reason, disposition }) => {
    const elapsed =
      elapsedMs === undefined ? undefined : `${elapsedMs} ms elapsed`;
    const line = [`Attempt ${id}`, disposition, state, elapsed, reason]
      .filter(Boolean)
      .join(" · ");
    return state === CombinedAttemptStates.UNCERTAIN
      ? `${line}\n${UNCERTAIN_NOTICE}`
      : line;
  });

const passage = z
  .object({
    kind: displayText,
    side: displayText,
    path: displayText,
    startLine: z.number(),
    endLine: z.number(),
    lines: z.array(displayText),
    label: displayText.optional(),
  })
  .transform(({ kind, side, path, startLine, endLine, lines, label }) => {
    const location = [label, kind, side, `${path}:${startLine}-${endLine}`]
      .filter(Boolean)
      .join(" · ");
    return [location, ...lines.map((line) => `  ${line}`)].join("\n");
  });

const outcome = z.object({
  title: displayText,
  explanation: displayText,
  how: displayText.optional(),
  visual: visualSchema,
  gaps: z.array(displayText).optional(),
});

const answer = z.object({
  headline: displayText,
  summary: displayText,
  area: displayText.optional(),
  why: displayText.optional(),
  flow: flowSchema,
  outcomes: z.array(outcome),
  omitted: z.number().optional(),
});
const result = z.object({
  id: displayText,
  baseSha: displayText,
  headSha: displayText,
});
const evidenceOutcome = outcome.extend({
  first: passage,
  related: z.array(passage),
});

function formatOutcome(view: z.infer<typeof outcome>): string {
  const lines = [view.title, view.explanation];
  if (view.how) {
    lines.push(`How it works · ${view.how}`);
  }
  if (view.visual) {
    lines.push(formatVisual(view.visual));
  }
  for (const gap of view.gaps ?? []) {
    lines.push(`Gap · ${gap}`);
  }
  return lines.join("\n");
}

type Opening = Pick<
  z.infer<typeof answer>,
  "headline" | "summary" | "area" | "why" | "flow"
>;

function listOpening(opening: Opening): readonly string[] {
  const { headline, summary, area, why, flow } = opening;
  const lines = [headline];
  if (summary) {
    lines.push(summary);
  }
  if (area) {
    lines.push(`Area · ${area}`);
  }
  if (why) {
    lines.push(`Why · ${why}`);
  }
  if (flow) {
    lines.push(formatFlow(flow));
  }
  return lines;
}

function listOmitted({ omitted }: z.infer<typeof answer>): readonly string[] {
  return omitted ? [`Outcomes left out, no verified code · ${omitted}`] : [];
}

function formatResult(view: z.infer<typeof result>): string {
  return `Result ${view.id} · ${view.baseSha}..${view.headSha}`;
}

const show = z
  .object({
    state: displayText,
    canRequest: z.boolean(),
    limitation: displayText.optional(),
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
      const { answer: saved } = view.result;
      lines.push(
        formatResult(view.result),
        ...listOpening(saved),
        ...saved.outcomes.map(formatOutcome),
        ...listOmitted(saved),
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
    resultId: displayText,
    answer: answer.extend({ outcomes: z.array(evidenceOutcome) }),
  })
  .transform((view) => {
    const lines = [`Result ${view.resultId}`, ...listOpening(view.answer)];
    for (const item of view.answer.outcomes) {
      lines.push(formatOutcome(item), item.first, ...item.related);
    }
    lines.push(...listOmitted(view.answer));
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
