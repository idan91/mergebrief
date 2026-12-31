import { z } from "zod/v4";

const HighlightFields = {
  TITLE: "title",
  EXPLANATION: "explanation",
  HOW: "how",
  TEXT: "text",
} as const;
const HighlightScopes = {
  INLINE: "inline",
  PART: "part",
  OUTCOME: "outcome",
} as const;

export const HighlightProposalSchema = z.strictObject({
  point: z.string(),
  field: z.enum(HighlightFields),
  quote: z.string(),
  scope: z.enum(HighlightScopes),
  effect: z.number().int(),
});

type Proposal = z.infer<typeof HighlightProposalSchema>;
type Target = Omit<Proposal, "effect">;
interface DisplayField extends Pick<Target, "point" | "field"> {
  text: string;
  visible: boolean;
}

export interface HighlightSnapshot {
  comparison: "previous" | "review";
  baseline: string;
  head: string;
  base: string;
  previousBase: string;
  briefDigest: string;
  resultId: string;
  answerDigest: string;
  authorized: boolean;
  current: boolean;
  fields: readonly DisplayField[];
}

interface HighlightRun {
  sent: HighlightSnapshot | undefined;
  viewed: HighlightSnapshot;
  /** One-based numbers of independently verified effects in the raw reply. */
  effects: readonly number[];
  claims: readonly (readonly Target[])[];
  proposals: readonly Proposal[];
}

const MAX_FIELD_BYTES = 8192;
const MAX_FIELDS = 32;

export function renderHighlightFields(
  view: HighlightSnapshot,
): string | undefined {
  if (!canAnnotate(view) || view.fields.length > MAX_FIELDS) {
    return undefined;
  }
  const fields = JSON.stringify(
    view.fields.map(({ point, field, text }) => ({ point, field, text })),
  );
  return Buffer.byteLength(fields) <= MAX_FIELD_BYTES ? fields : undefined;
}

function canAnnotate(view: HighlightSnapshot) {
  return (
    view.current &&
    view.authorized &&
    view.fields.length > 0 &&
    [
      view.resultId,
      view.answerDigest,
      view.briefDigest,
      view.base,
      view.previousBase,
      view.baseline,
      view.head,
    ].every(Boolean)
  );
}

function sameAnswer(sent: HighlightSnapshot, viewed: HighlightSnapshot) {
  return (
    canAnnotate(viewed) &&
    sent.comparison === viewed.comparison &&
    sent.baseline === viewed.baseline &&
    sent.head === viewed.head &&
    sent.base === viewed.base &&
    sent.previousBase === viewed.previousBase &&
    sent.resultId === viewed.resultId &&
    sent.answerDigest === viewed.answerDigest &&
    sent.briefDigest === viewed.briefDigest &&
    sent.fields.length === viewed.fields.length &&
    sent.fields.every(({ point, field, text }, index) => {
      const actual = viewed.fields[index];
      return (
        actual?.point === point &&
        actual.field === field &&
        actual.text === text
      );
    })
  );
}

interface HighlightRange {
  start: number;
  end: number;
  visible: boolean;
}

/** UTF-16 offsets refer only to this exact displayed field, after sanitisation. */
export function locateHighlight(
  view: HighlightSnapshot,
  target: Target,
): HighlightRange | undefined {
  const { point, field, quote } = target;
  const matches = view.fields.filter(
    (item) => item.point === point && item.field === field,
  );
  const [match] = matches;
  if (!canAnnotate(view) || !match || matches.length !== 1 || !quote.trim()) {
    return undefined;
  }
  const start = match.text.indexOf(quote);
  if (start < 0 || start !== match.text.lastIndexOf(quote)) {
    return undefined;
  }
  if (target.scope !== "inline" && quote !== match.text) {
    return undefined;
  }
  if (target.scope === "outcome" && field !== "title") {
    return undefined;
  }
  return { start, end: start + quote.length, visible: match.visible };
}

function sameTarget(a: Target, b: Target) {
  return (
    a.scope === b.scope &&
    a.point === b.point &&
    a.field === b.field &&
    a.quote === b.quote
  );
}

export function scoreHighlights({
  sent,
  viewed,
  effects,
  claims,
  proposals,
}: HighlightRun): HighlightScore {
  const opportunity =
    sent !== undefined && renderHighlightFields(sent) !== undefined;
  const valid = opportunity && sameAnswer(sent, viewed);
  const matched = new Set<number>();
  const scores = proposals.map((proposal) => {
    const location =
      valid &&
      effects.includes(proposal.effect) &&
      locateHighlight(viewed, proposal);
    const index = claims.findIndex((options) =>
      options.some((option) => sameTarget(option, proposal)),
    );
    const correct = Boolean(location && index >= 0 && !matched.has(index));
    if (correct) {
      matched.add(index);
    }
    return {
      scope: proposal.scope,
      correct,
      visible: correct && Boolean(location && location.visible),
    };
  });
  const wrong = scores.length - matched.size;
  return {
    comparison: sent?.comparison ?? viewed.comparison,
    opportunity,
    valid,
    stale: opportunity && !valid,
    expressible: valid ? claims.length : 0,
    located: matched.size,
    visible: scores.filter((item) => item.visible).length,
    wrong,
    noTarget: valid && !claims.length,
    noTargetFalse: valid && !claims.length ? wrong : 0,
    abstained: valid && !proposals.length,
    scores,
  };
}

export interface HighlightScore {
  comparison: HighlightSnapshot["comparison"];
  opportunity: boolean;
  valid: boolean;
  stale: boolean;
  expressible: number;
  located: number;
  visible: number;
  wrong: number;
  noTarget: boolean;
  noTargetFalse: number;
  abstained: boolean;
  scores: { scope: Proposal["scope"]; correct: boolean; visible: boolean }[];
}

function precision(scores: HighlightScore["scores"]) {
  const correct = scores.filter((item) => item.correct).length;
  return {
    proposed: scores.length,
    correct,
    precision: scores.length ? correct / scores.length : null,
  };
}

function summarize(rows: readonly HighlightScore[]) {
  const scores = rows.filter((row) => row.valid).flatMap((row) => row.scores);
  const expressible = rows.reduce((sum, row) => sum + row.expressible, 0);
  const totals = precision(scores);
  return {
    ...totals,
    cases: rows.length,
    opportunities: rows.filter((row) => row.opportunity).length,
    valid: rows.filter((row) => row.valid).length,
    stale: rows.filter((row) => row.stale).length,
    blocked: rows
      .filter((row) => !row.valid)
      .reduce((sum, row) => sum + row.scores.length, 0),
    expressible,
    visible: rows.reduce((sum, row) => sum + row.visible, 0),
    coverage: expressible ? totals.correct / expressible : null,
    abstentions: rows.filter((row) => row.abstained).length,
    noTarget: rows.filter((row) => row.noTarget).length,
    noTargetFalse: rows.reduce((sum, row) => sum + row.noTargetFalse, 0),
    byScope: {
      inline: precision(scores.filter((item) => item.scope === "inline")),
      part: precision(scores.filter((item) => item.scope === "part")),
      outcome: precision(scores.filter((item) => item.scope === "outcome")),
    },
  };
}

type HighlightReport = Record<
  HighlightSnapshot["comparison"],
  ReturnType<typeof summarize>
>;

export function summarizeHighlights(
  rows: readonly HighlightScore[],
): HighlightReport {
  return {
    previous: summarize(rows.filter((row) => row.comparison === "previous")),
    review: summarize(rows.filter((row) => row.comparison === "review")),
  };
}

interface Line {
  file: string;
  line: number;
}

/** Negative control. Only use independently checked new-side passage rows. */
export function overlappingPoints(
  head: string,
  passages: readonly (Line & { head: string; point: string; text: string })[],
  changed: readonly Line[],
) {
  const points = new Set<string>();
  for (const passage of passages) {
    if (
      passage.head === head &&
      passage.text.trim() &&
      changed.some(
        (row) => row.file === passage.file && row.line === passage.line,
      )
    ) {
      points.add(passage.point);
    }
  }
  return [...points];
}
