import type {
  CombinedAnswer,
  CombinedOutcome,
  CombinedPassage,
} from "types/combined";
import type { Mutable } from "types/utils";
import {
  parseCombinedAnswer,
  type ParsedOutcome,
  type PassageRequest,
} from "../answer";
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

const FIRST_GAP = "invalid-first";
const RELATED_GAP = "invalid-related";

/** The first verified passage leads, whichever one the reply put there. */
function resolveOutcome(
  source: Omit<EvidenceContext, "used">,
  { first: request, related, ...content }: ParsedOutcome,
): Omit<CombinedOutcome, "id"> | undefined {
  const context = { ...source, used: new Set<number>() };
  const passages: CombinedPassage[] = [];
  const gaps: string[] = [];
  const keepPassage = (wanted: PassageRequest | undefined, gap: string) => {
    const resolved = wanted && resolvePassage(context, wanted);
    if (resolved) {
      passages.push(...resolved);
    } else {
      gaps.push(gap);
    }
  };
  keepPassage(request, FIRST_GAP);
  for (const item of related) {
    keepPassage(item, RELATED_GAP);
  }
  const [first, ...rest] = passages;
  return first && { ...content, first, related: rest, gaps };
}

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

  const source = { input, rows, analyses: new Map() };
  const outcomes: CombinedOutcome[] = [];
  for (const item of parsed.value.outcomes) {
    const outcome = resolveOutcome(source, item);
    if (outcome) {
      outcomes.push({ id: String(outcomes.length + 1), ...outcome });
    }
  }
  if (!outcomes.length) {
    return { ok: false, error: EvidenceFailures.NO_VERIFIED_PASSAGE };
  }

  const { headline, summary } = parsed.value;
  const answer: Mutable<CombinedAnswer> = { headline, summary, outcomes };
  const omitted = parsed.value.outcomes.length - outcomes.length;
  if (omitted > 0) {
    answer.omitted = omitted;
  }
  return { ok: true, value: answer };
}
