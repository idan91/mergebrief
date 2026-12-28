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
import { planParts } from "./plan-parts";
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
  return tokens && maxTokens - tokens - PART_LIST_TOKENS;
}

interface ReadPart {
  readonly groups: readonly RequestGroup[];
  readonly reading: PatchReading;
}

function readPart(
  files: readonly ShownFile[],
  groups: readonly RequestGroup[],
): ReadPart | undefined {
  const patches = files.flatMap((file) => file.patches);
  const cuts = patches.flatMap(({ cut }, index) =>
    cut ? [[index, cut] as const] : [],
  );
  const diff = patches.map(({ text }) => text).join("");
  const reading = readPatches({ diff, cuts: new Map(cuts) });
  return reading && { groups, reading };
}

/** Whether one file fits in a part of its own, beside every group that changes it. */
function fitsAlone(
  input: ExplanationPacketInput,
  file: ShownFile,
  meter: ExplanationInputMeter,
  maxTokens: number,
): boolean {
  const { groups = [] } = input;
  const own = groups.filter(({ files = [] }) => files.includes(file.path));
  const part = readPart([file], own);
  if (!part) {
    return false;
  }
  const place = { number: PARTS, total: PARTS };
  const built = renderPacket(
    { ...input, groups: own },
    part.reading,
    meter,
    place,
  );
  return built.ok && built.value.inputTokens <= maxTokens;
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
  if (shown.diff.length > maxTokens * CHARS_PER_TOKEN * PARTS) {
    return { ok: false, error: PacketFailures.TOO_LARGE };
  }
  const files = await readFiles(shown, {
    meter,
    capacity,
    fitsAlone: (file) => fitsAlone(input, file, meter, maxTokens),
  });
  if (!files.ok) {
    return files;
  }

  const { groups = [] } = input;
  const total = files.value.reduce((sum, { tokens }) => sum + tokens, 0);
  const plan =
    total <= capacity
      ? [{ files: files.value, groups }]
      : planParts(files.value, groups, capacity);
  const parts = plan
    .map((part) => readPart(part.files, part.groups))
    .filter((part) => part !== undefined);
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
  return { ok: true, value: { packets, unread } };
}
