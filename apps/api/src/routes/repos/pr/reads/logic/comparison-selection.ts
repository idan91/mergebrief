import { createHash } from "node:crypto";
import type { ComparisonCertificate, BriefSpanRow } from "persistence";

type ComparisonSource = "narrative" | "delta";

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function buildSelection(
  row: ComparisonCertificate,
  source: ComparisonSource | "span",
): string {
  const body = source === "narrative" ? row.narrativeDigest : row.deltaDigest;
  const inputs = [
    String(row.pullRequestId),
    source,
    row.baselineSha,
    row.headSha,
    row.prevBaseSha,
    row.newBaseSha,
    row.marksDigest,
    source === "span" ? null : body,
  ];
  return source + "-" + digest(JSON.stringify(inputs));
}

export function matchesSelection(
  row: ComparisonCertificate,
  selection: string,
): boolean {
  if (selection.startsWith("span-")) {
    return buildSelection(row, "span") === selection;
  }
  const source = selection.startsWith("delta-") ? "delta" : "narrative";
  return buildSelection(row, source) === selection;
}

export function certifiesBody(
  row: ComparisonCertificate | undefined,
  selection: string,
  kind: ComparisonSource | "marks",
  body: string,
): boolean {
  if (!row || !matchesSelection(row, selection)) {
    return false;
  }
  if (kind === "marks") {
    return row.marksDigest === digest(body);
  }
  if (!selection.startsWith(kind + "-")) {
    return false;
  }
  const stored = kind === "delta" ? row.deltaDigest : row.narrativeDigest;
  return stored === digest(body);
}

export function matchesRevision(
  row: ComparisonCertificate,
  target: BriefSpanRow,
  prior: BriefSpanRow | undefined,
): boolean {
  const matches =
    row.headSha === target.headSha &&
    row.newBaseSha === target.baseSha &&
    row.prevBaseSha === (prior?.baseSha ?? target.baseSha);
  return matches;
}
