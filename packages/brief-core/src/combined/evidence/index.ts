import {
  CombinedVisualKinds,
  type CombinedAnswer,
  type CombinedOutcome,
  type CombinedPassage,
  type CombinedSmallerChange,
  type CombinedVisual,
} from "types/combined";
import type { Mutable } from "types/utils";
import {
  AnswerFailures,
  parseCombinedAnswer,
  type ParsedCombinedAnswer,
  type ParsedOutcome,
  type ParsedVisual,
  type PassageRequest,
} from "../answer";
import { indexPacket } from "./packet";
import { resolvePassage } from "./passage";
import {
  type CombinedRead,
  type CombinedReadInput,
  type EvidenceContext,
} from "./types";

export { type CombinedReadInput, type CombinedSource } from "./types";
export { MAX_CITED_ROWS } from "./passage";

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

/** Pictures stand only while the changed screen is one the packet listed. */
function resolveVisual(
  visual: ParsedVisual,
  pictures: readonly string[],
): CombinedVisual | undefined {
  if (visual.kind !== CombinedVisualKinds.PICTURES) {
    return visual;
  }
  const { kind, caption } = visual;
  const after = pictures[visual.after - 1];
  const before = visual.before && pictures[visual.before - 1];
  if (!after) {
    return undefined;
  }
  return before && before !== after
    ? { kind, caption, before, after }
    : { kind, caption, after };
}

const FIRST_GAP = "invalid-first";
const RELATED_GAP = "invalid-related";

/** The first verified passage leads, whichever one the reply put there. */
function resolveOutcome(
  source: Omit<EvidenceContext, "used">,
  { first: request, related, visual, entry: _entry, ...content }: ParsedOutcome,
): Omit<CombinedOutcome, "id"> | undefined {
  const context = { ...source, used: new Set<number>() };
  const passages: CombinedPassage[] = [];
  const gaps: string[] = [];
  const keepPassage = (wanted: PassageRequest | undefined, gap: string) => {
    const resolved = wanted && resolvePassage(context, wanted);
    if (resolved) {
      passages.push(resolved);
    } else {
      gaps.push(gap);
    }
  };
  keepPassage(request, FIRST_GAP);
  for (const item of related) {
    keepPassage(item, RELATED_GAP);
  }
  const [first, ...rest] = passages;
  if (!first) {
    return undefined;
  }
  const outcome: Mutable<Omit<CombinedOutcome, "id">> = {
    ...content,
    first,
    related: rest,
    gaps,
  };
  const drawn = visual && resolveVisual(visual, source.input.pictures);
  if (drawn) {
    outcome.visual = drawn;
  }
  return outcome;
}

/** `undefined` stands for a change whose passage could not be verified. */
function resolveSmaller(
  source: Omit<EvidenceContext, "used">,
  { passage: request, ...content }: ParsedCombinedAnswer["smaller"][number],
): CombinedSmallerChange | undefined {
  const context = { ...source, used: new Set<number>() };
  const passage = request && resolvePassage(context, request);
  return passage && { ...content, passage };
}

export function readCombinedAnswer(input: CombinedReadInput): CombinedRead {
  if (!bounded(input)) {
    return { ok: false, error: AnswerFailures.INVALID_PACKET };
  }
  const parsed = parseCombinedAnswer(input.response);
  if (!parsed.ok) {
    return parsed;
  }
  const rows = indexPacket(input);
  if (!rows) {
    return { ok: false, error: AnswerFailures.INVALID_PACKET };
  }

  const source = { input, rows, analyses: new Map() };
  const outcomes: CombinedOutcome[] = [];
  const ids = new Map<ParsedOutcome, string>();
  for (const item of parsed.value.outcomes) {
    const outcome = resolveOutcome(source, item);
    if (outcome) {
      const id = String(outcomes.length + 1);
      outcomes.push({ id, ...outcome });
      ids.set(item, id);
    }
  }
  if (!outcomes.length) {
    return { ok: false, error: AnswerFailures.NO_VERIFIED_PASSAGE };
  }

  const { outcomes: requested, smaller, check, ...opening } = parsed.value;
  const answer: Mutable<CombinedAnswer> = { ...opening, summary: "", outcomes };
  if (input.type) {
    answer.type = input.type;
  }
  if (check) {
    const outcomeId = check.outcome && ids.get(check.outcome);
    const { text } = check;
    answer.check = outcomeId ? { text, outcomeId } : { text };
  }
  const verified = smaller
    .map((item) => resolveSmaller(source, item))
    .filter((item) => item !== undefined);
  if (verified.length) {
    answer.smaller = verified;
  }
  if (input.shortened?.length) {
    answer.shortened = input.shortened;
  }
  const asked = requested.length + smaller.length;
  const omitted = asked - outcomes.length - verified.length;
  if (omitted > 0) {
    answer.omitted = omitted;
  }
  return { ok: true, value: answer };
}
