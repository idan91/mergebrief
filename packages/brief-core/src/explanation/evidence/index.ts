import {
  ExplanationVisualKinds,
  type ExplanationAnswer,
  type ExplanationOutcome,
  type ExplanationPassage,
  type ExplanationSmallerChange,
  type ExplanationVisual,
} from "types/explanation";
import type { Mutable } from "types/utils";
import {
  AnswerFailures,
  parseExplanationAnswer,
  type ParsedExplanationAnswer,
  type ParsedOutcome,
  type ParsedVisual,
  type PassageRequest,
} from "../answer";
import { indexPacket } from "./packet";
import { resolvePassage } from "./passage";
import {
  type ExplanationRead,
  type ExplanationReadInput,
  type EvidenceContext,
} from "./types";

export { type ExplanationReadInput, type ExplanationSource } from "./types";
export { MAX_CITED_ROWS } from "./passage";

const MAX_PACKET_CHARS = 8_000_000;
const MAX_FILE_CHARS = 1_048_576;
const MAX_SOURCE_CHARS = 16_777_216;
const MAX_SOURCE_FILES = 256;

function bounded(input: ExplanationReadInput) {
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
): ExplanationVisual | undefined {
  if (visual.kind !== ExplanationVisualKinds.PICTURES) {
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
): Omit<ExplanationOutcome, "id"> | undefined {
  const context = { ...source, used: new Set<number>() };
  const passages: ExplanationPassage[] = [];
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
  const outcome: Mutable<Omit<ExplanationOutcome, "id">> = {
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
  {
    passage: request,
    entry: _entry,
    ...content
  }: ParsedExplanationAnswer["smaller"][number],
): ExplanationSmallerChange | undefined {
  const context = { ...source, used: new Set<number>() };
  const passage = request && resolvePassage(context, request);
  return passage && { ...content, passage };
}

function trackExplainedGroups({ input, rows }: Omit<EvidenceContext, "used">) {
  const { covers } = input;
  const listed = covers?.groups.slice(0, covers.listed) ?? [];
  const verified = new Set<number>();

  function credit(entry: number | undefined, passage: ExplanationPassage) {
    const path = rows.get(passage.startId)?.paths.post;
    if (!path) {
      return;
    }
    if (entry !== undefined) {
      const group = listed[entry - 1];
      const matches =
        group && (!group.files?.length || group.files.includes(path));
      if (matches) {
        verified.add(entry - 1);
      }
      return;
    }

    // Smaller changes can omit the entry. A shared file alone cannot identify one.
    if (covers?.sharedPaths?.has(path)) {
      return;
    }
    const owners = listed.flatMap(({ files }, index) =>
      files?.includes(path) ? [index] : [],
    );
    const [only] = owners;
    if (only !== undefined && owners.length === 1) {
      verified.add(only);
    }
  }
  function readCoverage() {
    const groups = listed.filter((_, index) => verified.has(index));
    return covers ? { explained: { groups, files: covers.files } } : {};
  }
  return { credit, readCoverage };
}

export function readExplanationAnswer(
  input: ExplanationReadInput,
): ExplanationRead {
  if (!bounded(input)) {
    return { ok: false, error: AnswerFailures.INVALID_PACKET };
  }
  const parsed = parseExplanationAnswer(input.response, {
    requiresStrictGroupReferences: Boolean(input.covers),
  });
  if (!parsed.ok) {
    return parsed;
  }
  const rows = indexPacket(input);
  if (!rows) {
    return { ok: false, error: AnswerFailures.INVALID_PACKET };
  }

  const source = { input, rows, analyses: new Map() };
  const { credit, readCoverage } = trackExplainedGroups(source);
  const outcomes: ExplanationOutcome[] = [];
  const ids = new Map<ParsedOutcome, string>();
  for (const item of parsed.value.outcomes) {
    const outcome = resolveOutcome(source, item);
    if (outcome) {
      const id = String(outcomes.length + 1);
      outcomes.push({ id, ...outcome });
      ids.set(item, id);
      credit(item.entry, outcome.first);
    }
  }
  if (!outcomes.length) {
    return { ok: false, error: AnswerFailures.NO_VERIFIED_PASSAGE };
  }

  const { outcomes: requested, smaller, check, ...opening } = parsed.value;
  const answer: Mutable<ExplanationAnswer> = {
    ...opening,
    summary: "",
    outcomes,
  };
  if (input.type) {
    answer.type = input.type;
  }
  if (check) {
    const outcomeId = check.outcome && ids.get(check.outcome);
    const { text } = check;
    answer.check = outcomeId ? { text, outcomeId } : { text };
  }
  const verified: ExplanationSmallerChange[] = [];
  for (const item of smaller) {
    const change = resolveSmaller(source, item);
    if (change) {
      verified.push(change);
      credit(item.entry, change.passage);
    }
  }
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
  return { ok: true, value: answer, ...readCoverage() };
}
