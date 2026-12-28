import { ProviderConnectionTypes } from "types/connections";
import { ProductActionIds, ProductQueryIds } from "contract";
import { ExplanationAttemptStates } from "types/explanation";
import { Providers } from "types/generator-config";
import { z } from "zod/v4";
import { buildSkewError } from "../../utils";
import { listOpening, openingShape } from "./opening";
import { displayText } from "./utils";
import { formatVisual, visualSchema } from "./visual";

const estimate = z.object({
  available: z.boolean(),
  reason: displayText.optional(),
  quoteId: displayText.optional(),
  expiresAt: displayText.optional(),
  inputTokens: z.number().optional(),
  maxOutputTokens: z.number().optional(),
  calls: z.number().optional(),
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
  const { calls = 1 } = view;
  const each = calls > 1 ? " for each call" : "";
  const limits = [];
  if (view.inputTokens !== undefined) {
    const input = `${view.inputTokens} input tokens`;
    limits.push(calls > 1 ? `${input} before the last call` : input);
  }
  if (view.maxOutputTokens !== undefined) {
    limits.push(
      local
        ? `${view.maxOutputTokens} output tokens reserved${each}`
        : `${view.maxOutputTokens} max output tokens${each}`,
    );
  }
  if (calls > 1) {
    limits.push(`${calls} model calls, each one run of the daily cap`);
  }
  const launches =
    calls > 1 ? `${calls} local CLI launches` : "One local CLI launch";
  const notice = local
    ? `${launches}. Actual token use and internal retries may vary.`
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
    return state === ExplanationAttemptStates.UNCERTAIN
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
  section: z.number().optional().catch(undefined),
});

const smallerChange = z.object({
  title: displayText,
  text: displayText,
  section: z.number().optional().catch(undefined),
});

const answer = z.object({
  ...openingShape,
  outcomes: z.array(outcome),
  smaller: z.array(smallerChange).optional().catch(undefined),
  sections: z
    .array(z.object({ title: displayText, text: displayText }))
    .optional()
    .catch(undefined),
  unexplained: z.array(displayText).optional().catch(undefined),
  omitted: z.number().optional(),
  shortened: z.array(displayText).optional().catch(undefined),
});
const result = z.object({
  id: displayText,
  baseSha: displayText,
  headSha: displayText,
});
const evidenceAnswer = answer.extend({
  outcomes: z.array(
    outcome.extend({ first: passage, related: z.array(passage) }),
  ),
  smaller: z
    .array(smallerChange.extend({ passage }))
    .optional()
    .catch(undefined),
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

function formatSmaller({ title, text }: z.infer<typeof smallerChange>): string {
  return `Smaller change · ${title}: ${text}`;
}

function listOmitted({ omitted }: z.infer<typeof answer>): readonly string[] {
  return omitted ? [`Changes left out, no verified code · ${omitted}`] : [];
}

function listUnexplained({
  unexplained = [],
}: z.infer<typeof answer>): readonly string[] {
  return unexplained.map((title) => `Change group not explained · ${title}`);
}

function listShortened({
  shortened = [],
}: z.infer<typeof answer>): readonly string[] {
  return shortened.map((path) => `Generated file, contents not read · ${path}`);
}

interface AnswerChange {
  readonly section?: number | undefined;
  readonly lines: readonly string[];
}

/** Every change under the section it names. One that names none comes first, under no heading. */
function listChanges(
  { sections = [] }: z.infer<typeof answer>,
  changes: readonly AnswerChange[],
): readonly string[] {
  const grouped = Map.groupBy(changes, ({ section = 0 }) => {
    const isKnown = sections[section - 1] !== undefined;
    return isKnown ? section : 0;
  });
  const listLines = (section: number) =>
    grouped.get(section)?.flatMap(({ lines }) => lines) ?? [];
  return [
    ...listLines(0),
    ...sections.flatMap(({ title, text }, index) => [
      `Section · ${title}: ${text}`,
      ...listLines(index + 1),
    ]),
  ];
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
      const changes = [
        ...saved.outcomes.map((item) => ({
          section: item.section,
          lines: [formatOutcome(item)],
        })),
        ...(saved.smaller ?? []).map((item) => ({
          section: item.section,
          lines: [formatSmaller(item)],
        })),
      ];
      lines.push(
        formatResult(view.result),
        ...listOpening(saved),
        ...listChanges(saved, changes),
        ...listOmitted(saved),
        ...listUnexplained(saved),
        ...listShortened(saved),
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
    answer: evidenceAnswer,
  })
  .transform((view) => {
    const { answer: saved } = view;
    const changes = [
      ...saved.outcomes.map((item) => ({
        section: item.section,
        lines: [formatOutcome(item), item.first, ...item.related],
      })),
      ...(saved.smaller ?? []).map((item) => ({
        section: item.section,
        lines: [formatSmaller(item), item.passage],
      })),
    ];
    const lines = [
      `Result ${view.resultId}`,
      ...listOpening(saved),
      ...listChanges(saved, changes),
      ...listOmitted(saved),
      ...listUnexplained(saved),
      ...listShortened(saved),
    ];
    return lines.join("\n");
  });

const displays = {
  [ProductQueryIds.READ_EXPLANATION]: show,
  [ProductQueryIds.READ_EXPLANATION_HISTORY]: history,
  [ProductQueryIds.READ_EXPLANATION_EVIDENCE]: evidence,
  [ProductQueryIds.ESTIMATE_EXPLANATION]: estimate.transform(formatEstimate),
  [ProductQueryIds.READ_EXPLANATION_REQUEST]: attempt,
  [ProductActionIds.REQUEST_EXPLANATION]: attempt,
};

export type ExplanationOperationId = keyof typeof displays;

export function formatExplanation(
  id: ExplanationOperationId,
  body: string,
): string {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    throw buildSkewError("explanation");
  }
  const view = displays[id].safeParse(value);
  if (!view.success) {
    throw buildSkewError("explanation");
  }
  return view.data + "\n";
}
