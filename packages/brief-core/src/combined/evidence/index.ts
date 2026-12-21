import type { CombinedOutcome, CombinedPassage } from "types/combined";
import { parseCombinedAnswer } from "../answer";
import { indexPacket } from "./packet";
import { resolvePassage } from "./passage";
import {
  EvidenceFailures,
  type CombinedRead,
  type CombinedReadInput,
  type EvidenceContext,
} from "./types";

export {
  EvidenceFailures,
  type CombinedReadInput,
  type CombinedSource,
  type EvidenceFailure,
} from "./types";

const MAX_PACKET_CHARS = 8_000_000;
const MAX_FILE_CHARS = 1_048_576;
const MAX_SOURCE_CHARS = 16_777_216;
const MAX_SOURCE_FILES = 256;

function bounded(input: CombinedReadInput) {
  if (
    input.packet.length > MAX_PACKET_CHARS ||
    input.files.length > MAX_SOURCE_FILES
  ) {
    return false;
  }
  let remaining = MAX_SOURCE_CHARS;
  for (const file of input.files) {
    remaining -= file.text.length;
    if (file.text.length > MAX_FILE_CHARS || remaining < 0) {
      return false;
    }
  }
  return true;
}

const RELATED_GAP = "invalid-related";

export function readCombinedAnswer(input: CombinedReadInput): CombinedRead {
  if (!bounded(input)) {
    return { ok: false, error: EvidenceFailures.INVALID_PACKET };
  }
  const parsed = parseCombinedAnswer(input.response);
  if (!parsed.ok) {
    return parsed;
  }
  const rows = indexPacket(input);
  if (!rows) {
    return { ok: false, error: EvidenceFailures.INVALID_PACKET };
  }
  const context: EvidenceContext = {
    input,
    rows,
    used: new Set<number>(),
    analyses: new Map(),
  };
  const outcomes: CombinedOutcome[] = [];
  const firsts = parsed.value.outcomes.map((outcome) =>
    resolvePassage(context, outcome.first),
  );
  for (const [index, outcome] of parsed.value.outcomes.entries()) {
    const [first, ...extra] = firsts[index] ?? [];
    if (!first) {
      return { ok: false, error: EvidenceFailures.INVALID_FIRST };
    }
    const related: CombinedPassage[] = extra;
    const gaps: string[] = [];
    for (const request of outcome.related) {
      const passage = request && resolvePassage(context, request);
      if (passage) {
        related.push(...passage);
      } else {
        gaps.push(RELATED_GAP);
      }
    }
    outcomes.push({ ...outcome, first, related, gaps });
  }
  return { ok: true, value: { lead: parsed.value.lead, outcomes } };
}
