import { EXPLANATION_BYTES_PER_TOKEN } from "generators/explanation-body";
import type { Result } from "types/utils";
import { EXPLANATION_PROMPT, SPLIT_EXPLANATION_LIMITS } from "../answer";
import {
  hasComparison,
  matchesTotals,
  readPatches,
  shortenDiff,
  type PatchReading,
  type ShortenedDiff,
} from "./comparison";
import { readFiles, type ShownFile } from "./part-files";
import { measureLists } from "./measure-lists";
import { MAX_PART_GROUPS, planParts, type PlannedPart } from "./plan-parts";
import { COMPACT_PART_PROMPT, renderPacket } from "./render";
import { listPictures, renderRequest } from "./request";
import { fitsRowLimits, MAX_PATCH_ROWS } from "./safety";
import {
  PacketFailures,
  type ExplanationInputMeter,
  type ExplanationPacket,
  type ExplanationPacketInput,
  type ExplanationPacketResult,
  type ExplanationPacketsResult,
  type PacketFailure,
  type RequestGroup,
} from "./types";

const { PARTS } = SPLIT_EXPLANATION_LIMITS;

function measureWire(text: string, meter: ExplanationInputMeter): number {
  try {
    return meter.measureBytes?.(text) ?? meter.measurePacket(text) ?? Infinity;
  } catch {
    return Infinity;
  }
}

/** The room for rows and lists once everything a part repeats is in. */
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
  const repeated = `${input.prompt}\n${request}\n\n`;
  const scale = meter.measureBytes ? EXPLANATION_BYTES_PER_TOKEN : 1;
  const available = (maxTokens - meter.framingTokens) * scale;
  const bytes = measureWire(repeated, meter);
  return Number.isSafeInteger(bytes) ? available - bytes : undefined;
}

interface ReadPart {
  readonly groups: readonly RequestGroup[];
  readonly reading: PatchReading;
  readonly groupLimit?: number | undefined;
}

function readPart({
  files,
  groups,
  groupLimit,
}: PlannedPart<ShownFile>): ReadPart | undefined {
  const patches = files.flatMap((file) => file.patches);
  const cuts = patches.flatMap(({ cut }, index) =>
    cut ? [[index, cut] as const] : [],
  );
  const diff = patches.map(({ text }) => text).join("");
  const reading = readPatches({ diff, cuts: new Map(cuts) });
  return reading && { groups, reading, groupLimit };
}

interface SplitRoom {
  readonly meter: ExplanationInputMeter;
  readonly maxTokens: number;
  /** The room a part has for rows and lists. */
  readonly capacity: number;
}

/**
 * Whether one packet holds these files beside the groups they list, measured
 * on the packet itself.
 */
function fitsOnePacket(
  input: ExplanationPacketInput,
  planned: PlannedPart<ShownFile>,
  { meter, maxTokens }: SplitRoom,
): boolean {
  const patches = planned.files.flatMap((file) => file.patches);
  const chars = patches.reduce((sum, { text }) => sum + text.length, 0);
  const part =
    chars <= maxTokens * EXPLANATION_BYTES_PER_TOKEN
      ? readPart(planned)
      : undefined;
  if (!part) {
    return false;
  }
  const { groups, reading } = part;
  const built = renderPacket({ ...input, groups }, reading, meter, {
    includeNote: false,
  });
  const fits = built.ok && built.value.inputTokens <= maxTokens;
  return fits;
}

/** One packet when the rest fits without the files too large to read, or else parts. */
async function planPackets(
  input: ExplanationPacketInput,
  shown: ShortenedDiff,
  room: SplitRoom,
): Promise<Result<readonly PlannedPart<ShownFile>[], PacketFailure>> {
  const { groups = [] } = input;
  const { meter, capacity } = room;
  const empty = measureWire("", meter);
  const measure = (text: string) => measureWire(text, meter) - empty;
  const lists = measureLists(groups, measure);
  const limits = { capacity, most: PARTS, lists };
  const files = await readFiles(shown, {
    ...limits,
    groups,
    measure,
    fitsAlone: (file, own) =>
      fitsOnePacket(input, { files: [file], groups: own }, room),
  });
  if (!files.ok) {
    return files;
  }
  const whole = { files: files.value, groups };
  const fitsTogether = fitsOnePacket(input, whole, room);
  const value = fitsTogether ? [whole] : planParts(whole.files, groups, limits);
  return { ok: true, value };
}

async function readParts(
  input: ExplanationPacketInput,
  meter: ExplanationInputMeter,
  maxTokens: number,
): Promise<Result<readonly ReadPart[], PacketFailure>> {
  if (!hasComparison(input)) {
    return { ok: false, error: PacketFailures.INVALID_COMPARISON };
  }
  const shown = shortenDiff(input);
  const maxChars = maxTokens * EXPLANATION_BYTES_PER_TOKEN * PARTS;
  const fitsChars = shown.diff.length <= maxChars;
  const fitsParts =
    fitsChars && fitsRowLimits(shown.diff, MAX_PATCH_ROWS * PARTS);
  if (!fitsParts) {
    return { ok: false, error: PacketFailures.TOO_LARGE };
  }
  const capacity = readCapacity(input, meter, maxTokens);
  if (capacity === undefined) {
    return { ok: false, error: PacketFailures.UNMEASURABLE };
  }
  const plan = await planPackets(input, shown, { meter, maxTokens, capacity });
  if (!plan.ok) {
    return plan;
  }
  const parts = plan.value.map(readPart).filter((part) => part !== undefined);
  const readings = parts.map(({ reading }) => reading);
  if (!matchesTotals(readings, input)) {
    return { ok: false, error: PacketFailures.INVALID_COMPARISON };
  }
  const unread = readings.flatMap(({ shortened }) => shortened);
  const hasCutMore = unread.length > shown.cuts.size;
  const hasRows = readings.some(({ sourceMap }) => sourceMap.size);
  // Nothing is left to quote because the only files with code were too large.
  const isAllCut = hasCutMore && !hasRows;
  return isAllCut
    ? { ok: false, error: PacketFailures.TOO_LARGE }
    : { ok: true, value: parts };
}

/** Parts never draw a flow. Its instructions can give way to the scope note without splitting a group. */
function renderPart(
  input: ExplanationPacketInput,
  { groups, reading }: ReadPart,
  meter: ExplanationInputMeter,
  maxTokens: number,
): ExplanationPacketResult {
  const own = { ...input, groups: groups.slice(0, MAX_PART_GROUPS) };
  const noted = renderPacket(own, reading, meter, { includeNote: true });
  const isFull = noted.ok && noted.value.inputTokens > maxTokens;
  if (!isFull || input.prompt !== EXPLANATION_PROMPT) {
    return noted;
  }
  return renderPacket({ ...own, prompt: COMPACT_PART_PROMPT }, reading, meter, {
    includeNote: true,
  });
}

function findSharedPaths(groups: readonly RequestGroup[] = []) {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const { files } of groups) {
    for (const path of new Set(files)) {
      if (seen.has(path)) {
        shared.add(path);
      }
      seen.add(path);
    }
  }
  return shared;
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

  const sharedPaths = findSharedPaths(input.groups);
  const packets: ExplanationPacket[] = [];
  const unread = bare.map(({ groups, reading }) => ({
    groups,
    files: reading.files,
  }));
  const assigned = new Set(parts.value.flatMap(({ groups }) => groups));
  const unassigned = input.groups?.filter((group) => !assigned.has(group));
  if (unassigned?.length) {
    unread.push({ groups: unassigned, files: [] });
  }
  for (const part of quotable) {
    const built =
      total > 1
        ? renderPart(input, part, meter, maxTokens)
        : renderPacket(
            { ...input, groups: part.groups.slice(0, part.groupLimit) },
            part.reading,
            meter,
            {
              includeNote: false,
            },
          );
    if (!built.ok) {
      return built;
    }
    if (built.value.inputTokens > maxTokens) {
      return { ok: false, error: PacketFailures.TOO_LARGE };
    }
    const covers = sharedPaths.size
      ? { ...built.value.covers, sharedPaths }
      : built.value.covers;
    const listed = covers.groups.length;
    const overflow = listed < part.groups.length;
    if (overflow) {
      unread.push({ groups: part.groups.slice(listed), files: [] });
      packets.push({
        ...built.value,
        covers: { ...covers, groups: part.groups, listed },
      });
    } else {
      packets.push({ ...built.value, covers });
    }
  }
  return { ok: true, value: { packets, unread, isSplit: true } };
}
