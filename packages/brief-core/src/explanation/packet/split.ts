import type { Result } from "types/utils";
import { SPLIT_EXPLANATION_LIMITS } from "../answer";
import {
  hasComparison,
  matchesTotals,
  readPatches,
  shortenDiff,
  type PatchReading,
} from "./comparison";
import { readFiles, type ShownFile } from "./part-files";
import { planParts, type PlannedPart } from "./plan-parts";
import {
  describeCoverage,
  describePart,
  measureInput,
  renderPacket,
} from "./render";
import { listPictures, renderRequest } from "./request";
import {
  PacketFailures,
  type ExplanationInputMeter,
  type ExplanationPacket,
  type ExplanationPacketInput,
  type ExplanationPacketsResult,
  type PacketFailure,
  type RequestGroup,
} from "./types";

const { PARTS } = SPLIT_EXPLANATION_LIMITS;
/** Room for the change groups and the shortened files a part lists. */
const PART_LIST_TOKENS = 30_000;
/** A token is counted for every two bytes, and a character is at least one. */
const CHARS_PER_TOKEN = 2;

/** The room for rows once everything a part repeats is in. */
function readCapacity(
  input: ExplanationPacketInput,
  meter: ExplanationInputMeter,
  maxTokens: number,
): number | undefined {
  const request = renderRequest(
    { ...input, groups: [], shortened: [] },
    listPictures(input),
    input.guides,
  );
  const note = describePart({ number: PARTS, total: PARTS });
  const repeated = `${input.prompt}\n${note}\n${request}\n\n`;
  const tokens = measureInput(repeated, meter);
  const capacity = tokens && maxTokens - tokens - PART_LIST_TOKENS;
  return capacity;
}

interface ReadPart {
  readonly groups: readonly RequestGroup[];
  readonly reading: PatchReading;
}

function readPart({
  files,
  groups,
}: PlannedPart<ShownFile>): ReadPart | undefined {
  const patches = files.flatMap((file) => file.patches);
  const cuts = patches.flatMap(({ cut }, index) =>
    cut ? [[index, cut] as const] : [],
  );
  const diff = patches.map(({ text }) => text).join("");
  const reading = readPatches({ diff, cuts: new Map(cuts) });
  return reading && { groups, reading };
}

/** Whether one packet holds these files beside the groups they list, measured on the packet itself. */
function fitsOnePacket(
  input: ExplanationPacketInput,
  planned: PlannedPart<ShownFile>,
  meter: ExplanationInputMeter,
  maxTokens: number,
): boolean {
  const patches = planned.files.flatMap((file) => file.patches);
  const chars = patches.reduce((sum, { text }) => sum + text.length, 0);
  const part =
    chars <= maxTokens * CHARS_PER_TOKEN ? readPart(planned) : undefined;
  if (!part) {
    return false;
  }
  const { groups, reading } = part;
  const place = { number: PARTS, total: PARTS };
  const built = renderPacket({ ...input, groups }, reading, meter, place);
  const fits = built.ok && built.value.inputTokens <= maxTokens;
  return fits;
}

async function readParts(
  input: ExplanationPacketInput,
  meter: ExplanationInputMeter,
  maxTokens: number,
): Promise<Result<readonly ReadPart[], PacketFailure>> {
  if (!hasComparison(input)) {
    return { ok: false, error: PacketFailures.INVALID_COMPARISON };
  }
  const capacity = readCapacity(input, meter, maxTokens);
  if (capacity === undefined) {
    return { ok: false, error: PacketFailures.UNMEASURABLE };
  }
  const shown = shortenDiff(input);
  const maxChars = maxTokens * CHARS_PER_TOKEN * PARTS;
  if (shown.diff.length > maxChars) {
    return { ok: false, error: PacketFailures.TOO_LARGE };
  }
  const { groups = [] } = input;
  const files = await readFiles(shown, {
    meter,
    capacity,
    groups,
    fitsAlone: (file, own) =>
      fitsOnePacket(input, { files: [file], groups: own }, meter, maxTokens),
  });
  if (!files.ok) {
    return files;
  }

  // Without the files too large to read, the rest can fit in one packet after all.
  const whole = { files: files.value, groups };
  const plan = fitsOnePacket(input, whole, meter, maxTokens)
    ? [whole]
    : planParts(files.value, groups, capacity);
  const parts = plan.map(readPart).filter((part) => part !== undefined);
  const readings = parts.map(({ reading }) => reading);
  return matchesTotals(readings, input)
    ? { ok: true, value: parts }
    : { ok: false, error: PacketFailures.INVALID_COMPARISON };
}

/** The pull request in parts, for one whose single packet is over the limit. */
export async function splitPacket(
  input: ExplanationPacketInput,
  meter: ExplanationInputMeter,
  maxTokens: number,
): Promise<ExplanationPacketsResult> {
  const parts = await readParts(input, meter, maxTokens);
  if (!parts.ok) {
    return parts;
  }
  const quotable = parts.value.filter(({ reading }) => reading.sourceMap.size);
  const bare = parts.value.filter(({ reading }) => !reading.sourceMap.size);
  if (!quotable.length) {
    return { ok: false, error: PacketFailures.NO_SOURCE_ROWS };
  }
  const total = quotable.length;
  if (total > PARTS) {
    return { ok: false, error: PacketFailures.TOO_LARGE };
  }

  const packets: ExplanationPacket[] = [];
  for (const [index, { groups, reading }] of quotable.entries()) {
    const place = total > 1 ? { number: index + 1, total } : undefined;
    const built = renderPacket({ ...input, groups }, reading, meter, place);
    if (!built.ok) {
      return built;
    }
    if (built.value.inputTokens > maxTokens) {
      return { ok: false, error: PacketFailures.TOO_LARGE };
    }
    packets.push(built.value);
  }
  const unread = bare.map(({ groups, reading }) =>
    describeCoverage(groups, reading.files),
  );
  return { ok: true, value: { packets, unread, isSplit: true } };
}
