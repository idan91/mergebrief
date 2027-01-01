import type {
  HighlightProposal,
  RevisionEffect,
  RevisionHighlights,
} from "brief-core/types";
import {
  renderHighlightFields,
  readHighlights,
  locateHighlight,
  type HighlightSnapshot,
  type HighlightTarget,
} from "brief-core/highlights";

interface HighlightAlternative extends HighlightTarget {
  effect: number;
}

interface HighlightRun {
  artifact: {
    effects?: readonly RevisionEffect[] | undefined;
    highlights?: RevisionHighlights | undefined;
  };
  sent: HighlightSnapshot | undefined;
  viewed: HighlightSnapshot;
  /** One-based numbers of independently verified effects in the raw reply. */
  effects: readonly number[];
  claims: readonly (readonly HighlightAlternative[])[];
  proposals: readonly HighlightProposal[] | undefined;
}

function sameAnswer(sent: HighlightSnapshot, viewed: HighlightSnapshot) {
  return (
    renderHighlightFields(viewed) !== undefined &&
    sent.comparison === viewed.comparison &&
    sent.baseline === viewed.baseline &&
    sent.head === viewed.head &&
    sent.base === viewed.base &&
    sent.previousBase === viewed.previousBase &&
    sent.resultId === viewed.resultId &&
    sent.answerDigest === viewed.answerDigest &&
    sent.briefDigest === viewed.briefDigest &&
    sent.fields.length === viewed.fields.length &&
    sent.fields.every(({ point, field, text, group, incomplete }, index) => {
      const actual = viewed.fields[index];
      return (
        actual?.point === point &&
        actual.field === field &&
        actual.group === group &&
        actual.incomplete === incomplete &&
        actual.text === text
      );
    })
  );
}

function matchesQuote(
  expected: HighlightAlternative,
  actual: HighlightProposal,
) {
  if (expected.quote === actual.quote) {
    return true;
  }
  const inline = expected.scope === "inline" && actual.scope === "inline";
  return (
    inline &&
    (expected.quote === actual.quote + "." ||
      actual.quote === expected.quote + ".")
  );
}

function matchesTarget(
  expected: HighlightAlternative,
  actual: HighlightProposal,
) {
  return (
    expected.effect === actual.effect &&
    expected.scope === actual.scope &&
    expected.point === actual.point &&
    expected.field === actual.field &&
    matchesQuote(expected, actual)
  );
}

function adjacentClaims(
  viewed: HighlightSnapshot,
  claims: HighlightRun["claims"],
  actual: HighlightProposal,
): number[] {
  if (actual.scope !== "inline") {
    return [];
  }
  const owners = new Map<string, number | undefined>();
  for (const [claim, options] of claims.entries()) {
    for (const option of options) {
      const eligible =
        option.scope === "inline" &&
        option.effect === actual.effect &&
        option.point === actual.point &&
        option.field === actual.field &&
        actual.quote.includes(option.quote);
      if (!eligible) {
        continue;
      }
      if (!locateHighlight(viewed, option)) {
        continue;
      }
      const ambiguous =
        owners.has(option.quote) && owners.get(option.quote) !== claim;
      owners.set(option.quote, ambiguous ? undefined : claim);
    }
  }
  const pieces = [...owners].sort(
    ([left], [right]) => left.length - right.length,
  );
  const covered = new Set<number>();
  // A shorter label may leave words that only its longer alternative covers.
  function cover(rest: string): boolean {
    for (const [quote, claim] of pieces) {
      if (claim === undefined) {
        continue;
      }
      const available = !covered.has(claim) && rest.startsWith(quote);
      if (!available) {
        continue;
      }
      const tail = rest.slice(quote.length);
      const complete = !tail || tail === ".";
      if (complete && covered.size > 0) {
        covered.add(claim);
        return true;
      }
      const separator = /^(?:,? and |[.,]? )/.exec(tail);
      if (!separator || separator[0] === tail) {
        continue;
      }
      covered.add(claim);
      if (cover(tail.slice(separator[0].length))) {
        return true;
      }
      covered.delete(claim);
    }
    return false;
  }

  const matched = cover(actual.quote);
  return matched ? [...covered] : [];
}

function matchClaims(
  viewed: HighlightSnapshot,
  claims: HighlightRun["claims"],
  actual: HighlightProposal,
) {
  const combined = adjacentClaims(viewed, claims, actual);
  const alternatives = combined.length
    ? combined
    : claims.flatMap((options, index) => {
        const matches = options.some((option) => matchesTarget(option, actual));
        return matches ? [index] : [];
      });
  return { alternatives, combined };
}

export function scoreHighlights({
  sent,
  viewed,
  artifact,
  effects,
  claims,
  proposals,
}: HighlightRun): HighlightScore {
  const opportunity =
    sent !== undefined && renderHighlightFields(sent) !== undefined;
  const valid = opportunity && sameAnswer(sent, viewed);
  const ranges =
    valid && artifact.effects && artifact.highlights
      ? readHighlights(viewed, artifact.effects, artifact.highlights)
      : [];
  const retained = ranges.map((range) => {
    const field = viewed.fields.find(
      (item) => item.point === range.point && item.field === range.field,
    );
    const quote = field?.text.slice(range.start, range.end) ?? "";
    const actual = { ...range, quote };
    const correct =
      effects.includes(range.effect) &&
      matchClaims(viewed, claims, actual).alternatives.length > 0;
    return { correct, visible: field?.visible === true };
  });
  const retainedErrors = retained.filter((item) => !item.correct);
  const candidates = (proposals ?? []).map((proposal) => {
    const location =
      valid &&
      effects.includes(proposal.effect) &&
      locateHighlight(viewed, proposal);
    const { alternatives, combined } = location
      ? matchClaims(viewed, claims, proposal)
      : { alternatives: [], combined: [] };
    const identity = JSON.stringify([
      proposal.point,
      proposal.field,
      proposal.scope,
      proposal.effect,
      proposal.quote,
    ]);
    const correct = alternatives.length > 0;
    const delivered =
      correct &&
      Boolean(location) &&
      ranges.some(
        (range) =>
          location &&
          range.effect === proposal.effect &&
          range.point === proposal.point &&
          range.field === proposal.field &&
          range.scope === proposal.scope &&
          range.start === location.start &&
          range.end === location.end,
      );
    return {
      alternatives,
      combined,
      identity,
      scope: proposal.scope,
      correct,
      delivered,
      visible: delivered && Boolean(location && location.visible),
    };
  });
  const matched = new Map<number, (typeof candidates)[number]>();
  function assign(
    candidate: (typeof candidates)[number],
    seen: Set<number>,
  ): boolean {
    for (const claim of candidate.alternatives) {
      if (seen.has(claim)) {
        continue;
      }
      seen.add(claim);
      const prior = matched.get(claim);
      if (!prior || (!prior.combined.length && assign(prior, seen))) {
        matched.set(claim, candidate);
        return true;
      }
    }
    return false;
  }
  // Keep each higher-priority match when a later proposal needs its claim.
  const ranked = candidates.toSorted(
    (left, right) =>
      Number(right.visible) - Number(left.visible) ||
      Number(right.delivered) - Number(left.delivered) ||
      left.identity.localeCompare(right.identity),
  );
  const used = new Set<string>();
  for (const candidate of ranked) {
    if (candidate.correct && !used.has(candidate.identity)) {
      used.add(candidate.identity);
      if (!candidate.combined.length) {
        assign(candidate, new Set());
        continue;
      }
      for (const claim of candidate.combined) {
        const prior = matched.get(claim);
        if (
          !prior ||
          (!prior.combined.length && assign(prior, new Set([claim])))
        ) {
          matched.set(claim, candidate);
        }
      }
    }
  }
  const delivered = new Set<number>();
  const visible = new Set<number>();
  for (const [claim, candidate] of matched) {
    if (!candidate.delivered) {
      continue;
    }
    delivered.add(claim);
    if (candidate.visible) {
      visible.add(claim);
    }
  }
  const credited = new Set(matched.values());
  const scores = candidates.map((candidate) => {
    const correct = credited.has(candidate);
    return {
      scope: candidate.scope,
      correct,
      delivered: correct && candidate.delivered,
      visible: correct && candidate.visible,
    };
  });
  const wrong = scores.length - credited.size;
  return {
    comparison: sent?.comparison ?? viewed.comparison,
    opportunity,
    valid,
    stale: opportunity && !valid,
    expressible: opportunity ? claims.length : 0,
    rendered: retained.length,
    renderedFalse: retainedErrors.length,
    visibleFalse: retainedErrors.filter((item) => item.visible).length,
    located: credited.size,
    delivered: delivered.size,
    visible: visible.size,
    wrong,
    noTarget: valid && !claims.length,
    noTargetFalse: valid && !claims.length ? wrong : 0,
    abstained: valid && proposals?.length === 0,
    malformed: valid && proposals === undefined,
    scores,
  };
}

export interface HighlightScore {
  comparison: HighlightSnapshot["comparison"];
  opportunity: boolean;
  valid: boolean;
  stale: boolean;
  expressible: number;
  rendered: number;
  renderedFalse: number;
  visibleFalse: number;
  located: number;
  delivered: number;
  visible: number;
  wrong: number;
  noTarget: boolean;
  noTargetFalse: number;
  abstained: boolean;
  malformed: boolean;
  scores: {
    scope: HighlightProposal["scope"];
    correct: boolean;
    delivered: boolean;
    visible: boolean;
  }[];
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
  const rendered = rows.reduce((sum, row) => sum + row.rendered, 0);
  const renderedFalse = rows.reduce((sum, row) => sum + row.renderedFalse, 0);
  const visibleFalse = rows.reduce((sum, row) => sum + row.visibleFalse, 0);
  const renderedPrecision = rendered
    ? (rendered - renderedFalse) / rendered
    : undefined;
  const delivered = rows.reduce((sum, row) => sum + row.delivered, 0);
  return {
    ...totals,
    rendered,
    renderedFalse,
    visibleFalse,
    renderedPrecision,
    cases: rows.length,
    opportunities: rows.filter((row) => row.opportunity).length,
    valid: rows.filter((row) => row.valid).length,
    stale: rows.filter((row) => row.stale).length,
    blocked: rows
      .filter((row) => !row.valid)
      .reduce((sum, row) => sum + row.scores.length, 0),
    expressible,
    visible: rows.reduce((sum, row) => sum + row.visible, 0),
    delivered,
    coverage: expressible ? delivered / expressible : null,
    malformed: rows.filter((row) => row.malformed).length,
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
